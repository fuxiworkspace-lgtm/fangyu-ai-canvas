package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"

	"gorm.io/gorm"
)

func (s *Service) tickBatchRedraw(ctx context.Context) {
	if ctx.Err() != nil || s.IsDraining() {
		return
	}
	if enabled, err := s.FeatureEnabled(FeatureShortDrama); err != nil || !enabled {
		return
	}
	users, err := s.repo.BatchRedrawUsers()
	if err != nil {
		slog.Warn("batch redraw queue read failed", "error", err)
		return
	}
	for _, userID := range users {
		if ctx.Err() != nil {
			return
		}
		err := s.withBatchRedrawQueue(ctx, userID, func() error {
			queue, err := s.repo.BatchRedrawQueue(userID)
			if err != nil || queue.Paused {
				return err
			}
			job, err := s.repo.NextBatchRedrawJob(userID)
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			if err != nil {
				return err
			}
			return s.advanceBatchRedraw(job)
		})
		var busy *AppError
		if err != nil && !(errors.As(err, &busy) && busy.Status == 409) {
			slog.Warn("batch redraw could not advance", "user", userID, "error", err)
		}
	}
}

func (s *Service) advanceBatchRedraw(job model.BatchRedrawJob) error {
	var settings BatchRedrawSettings
	if err := json.Unmarshal([]byte(job.SettingsJSON), &settings); err != nil {
		return s.failBatchRedraw(job, "无法读取本条任务的设置，请重新提交视频")
	}
	switch job.Stage {
	case "analysis":
		return s.advanceBatchAnalysis(job, settings)
	case "production", "render":
		return s.advanceBatchProduction(job, settings)
	default:
		return s.failBatchRedraw(job, "无法恢复本条任务的制作阶段")
	}
}

func (settings BatchRedrawSettings) direction() string {
	plot := map[string]string{"preserve": "保留主要情节、人物关系与事件顺序", "adapt": "允许在保留核心冲突的前提下重新组织情节"}[settings.Plot]
	dialogue := map[string]string{"preserve": "保留可辨认的原台词及其语言", "localize": "按目标地区和目标语言本地化台词，保留原意", "shorten": "压缩台词、保留信息和语气，指定目标语言时同步调整"}[settings.Dialogue]
	return strings.Join([]string{plot, dialogue,
		"画风：" + firstNonEmpty(settings.Style, "沿用原视频的视觉方向"),
		"地区：" + firstNonEmpty(settings.Region, "沿用原片"),
		"台词语言：" + firstNonEmpty(settings.Language, "沿用原片"),
	}, "。") + "。"
}

func (settings BatchRedrawSettings) analysisPrompt() string {
	directive := ""
	if settings.Review == "auto" {
		directive = "提交前检查人物关系、时间顺序、说话人和全片时长，直接修正遗漏和矛盾。"
	}
	return fmt.Sprintf(`观看完整源视频，按时间顺序拆出覆盖全片的分镜。成片比例 %s，每个镜头时长大于零且不超过 %d 秒。%s%s
只返回 JSON 对象 {"shots":[...]}。每个镜头填写 scene、characters（姓名数组）、props（名称数组）、speaker、dialogue、action、shotSize、camera、durationSeconds、imagePrompt。action 记录可观察的表演、人物关系、动作和环境细节，不确定的内容标明无法辨认。连续镜头中的角色及场景统一命名。无台词时填空字符串。`,
		settings.AspectRatio, settings.SegmentSeconds, settings.direction(), directive)
}

func (s *Service) advanceBatchAnalysis(job model.BatchRedrawJob, settings BatchRedrawSettings) error {
	if job.AnalysisTaskID == "" {
		resource, err := s.repo.ResourceForUser(job.UserID, job.SourceID)
		if errors.Is(err, gorm.ErrRecordNotFound) || (err == nil && resource.Status != model.ResourceStatusReady) {
			return s.failBatchRedraw(job, "源视频已删除或不可读取")
		}
		if err != nil {
			return err
		}
		remaining := settings.BudgetMicrocredits - job.AnalysisSpent
		if remaining <= 0 {
			return s.failBatchRedraw(job, "视频理解已用完本条预算，请提高预算后重新提交")
		}
		choice, prepare := settings.Models.Text, &creationTaskPreparation{}
		prompt := settings.analysisPrompt()
		if job.RemakeID != "" {
			prompt += " 同一个 JSON 对象还需包含 relationships 字符串数组，简要记录可确认的人物关系；没有依据则返回空数组。"
			if settings.RemakeGenre != "" {
				prompt += " 作品类型：" + settings.RemakeGenre + "。"
			}
			if settings.RemakeLayout == "whole" {
				prompt += " 另返回 episodeStarts 数组，给出第2集起每集首镜在 shots 中的序号（从1起算）。短剧按明确的集标题或情节断点，电影按场次，最多19个。没有可靠切点时返回空数组。"
			}
		}
		task, err := s.CreateTask(job.UserID, CreateTaskRequest{Type: "canvas_text", Operation: "text", Prompt: prompt,
			LogicalModelID: choice.LogicalModelID, Model: choice.ModelKey, creationPrepare: prepare,
			Input: map[string]any{"mode": "text", "prompt": prompt, "config": map[string]any{"channelId": choice.ChannelID, "model": choice.ModelKey},
				"textOptions": map[string]any{"stream": false}, "metadata": map[string]any{"source": "batch_redraw", "batchJobId": job.ID},
				"referenceVideos": []any{map[string]any{"id": resource.ID, "name": job.Title, "type": "video", "storageKey": "resource:" + resource.ID, "durationMs": resource.DurationMs}},
			}})
		if err != nil {
			return s.batchUserError(job, err)
		}
		order := prepare.Order
		if order != nil {
			if order.AmountMicrocredits > remaining {
				return s.failBatchRedraw(job, "视频理解报价超过本条剩余积分预算")
			}
			order.ChargeLimitSet, order.ChargeLimitMicrocredits = true, order.AmountMicrocredits
			task.AuthorizedChargeMicrocredits = order.AmountMicrocredits
		}
		var input map[string]any
		if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
			return err
		}
		if err := s.protectTaskSecrets(input); err != nil {
			return err
		}
		encoded, err := json.Marshal(input)
		if err != nil {
			return err
		}
		task.InputJSON = string(encoded)
		return s.attachBatchTask(job, task, order, map[string]any{"status": model.BatchRedrawRunning, "analysis_task_id": task.ID})
	}
	task, err := s.repo.TaskForUser(job.UserID, job.AnalysisTaskID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return s.failBatchRedraw(job, "视频理解任务已被删除")
	}
	if err != nil || !batchTaskTerminal(task) {
		return err
	}
	cost, err := (&dramaRun{s: s}).taskCost(task)
	var settling *dramaPendingBilling
	if errors.As(err, &settling) {
		return nil
	}
	if err != nil {
		return err
	}
	spent := job.AnalysisSpent + cost
	if task.Status != model.TaskStatusSucceeded {
		return s.failBatchAnalysis(job, spent, firstNonEmpty(task.Error, "视频理解失败"))
	}
	text, err := dramaTaskText(task)
	if err != nil {
		return s.failBatchAnalysis(job, spent, "视频理解模型没有返回分镜")
	}
	shots, err := production.ParseStoryboardSource(text)
	if err != nil || len(shots) == 0 {
		return s.failBatchAnalysis(job, spent, "视频理解模型没有返回有效分镜，请重试")
	}
	if spent >= settings.BudgetMicrocredits {
		return s.failBatchAnalysis(job, spent, "视频理解已用完本条预算，请提高预算后重新提交")
	}
	if job.RemakeID != "" {
		return s.recordVideoRemakeAnalysis(job, text, shots, settings.SegmentSeconds, spent)
	}
	storyboard, err := json.Marshal(map[string]any{"shots": shots})
	if err != nil {
		return err
	}
	name := truncateRunes(job.Title, 40) + " · " + job.ID[:12]
	if job.Series != "未分组" {
		name = truncateRunes(job.Series, 24) + " · " + name
	}
	creation, err := s.prepareDramaCreation(job.UserID, job.ID, CreateDramaRequest{Name: name, SourceFormat: production.SourceStoryboard, Start: true,
		Settings: settings.dramaSettings(), BudgetMicrocredits: settings.BudgetMicrocredits - spent,
		Chapters: []DramaChapterInput{{Title: job.Title, Text: string(storyboard)}},
	})
	if err != nil {
		var problem *AppError
		if errors.As(err, &problem) && problem.Status < 500 {
			return s.failBatchAnalysis(job, spent, problem.Message)
		}
		return err
	}
	return s.repo.Transaction(func(tx *repository.Repository) error {
		if err := tx.CreateDramaProject(&creation.project, creation.chapters, &creation.production, creation.episodes...); err != nil {
			return err
		}
		return tx.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawRunning, "stage": "production", "analysis_spent": spent,
			"project_id": creation.project.ID, "episode_id": creation.episodes[0].ID})
	})
}

func batchTaskTerminal(task *model.Task) bool {
	return task != nil && (task.Status == model.TaskStatusSucceeded || task.Status == model.TaskStatusFailed || task.Status == model.TaskStatusCancelled)
}

func (s *Service) failBatchAnalysis(job model.BatchRedrawJob, spent int64, message string) error {
	return s.repo.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawFailed, "analysis_spent": spent, "error": truncateRunes(message, 800)})
}

func (s *Service) failBatchRedraw(job model.BatchRedrawJob, message string) error {
	return s.repo.Transaction(func(tx *repository.Repository) error {
		if job.ProjectID != "" && job.Stage == "production" {
			status, err := tx.DramaProductionStatusForUpdate(job.ProjectID)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if status == model.DramaStatusRunning {
				if err := tx.UpdateDramaProduction(job.ProjectID, map[string]any{"status": model.DramaStatusPaused, "pause_reason": batchRedrawQueuePause}); err != nil {
					return err
				}
			}
		}
		return tx.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawFailed, "error": truncateRunes(message, 800)})
	})
}

func (s *Service) batchUserError(job model.BatchRedrawJob, err error) error {
	var problem *AppError
	var modelProblem *ModelError
	switch {
	case errors.As(err, &problem) && problem.Status < 500 && problem.Status != 429:
		return s.failBatchRedraw(job, problem.Message)
	case errors.As(err, &modelProblem):
		return s.failBatchRedraw(job, modelProblem.Error())
	case errors.Is(err, repository.ErrInsufficientCredits):
		return s.failBatchRedraw(job, "积分不足，充值后可只重跑失败任务")
	case errors.Is(err, repository.ErrLogicalModelUnavailable):
		return s.failBatchRedraw(job, "所选模型当前不可用，请检查后台渠道配置")
	default:
		var poolError *repository.InsufficientPoolCreditsError
		if errors.As(err, &poolError) {
			return s.failBatchRedraw(job, poolError.Error())
		}
		return err
	}
}

func (s *Service) attachBatchTask(job model.BatchRedrawJob, task *model.Task, order *model.BillingOrder, fields map[string]any) error {
	policy, err := s.RuntimePolicy()
	if err != nil {
		return err
	}
	if order != nil {
		task.BillingOrderID = order.ID
	}
	s.storageMu.Lock()
	err = s.repo.Transaction(func(tx *repository.Repository) error {
		if err := createTaskWithStorageQuotaRepository(tx, task, order, policy); err != nil {
			return err
		}
		return tx.UpdateBatchRedrawJob(job, fields)
	})
	s.storageMu.Unlock()
	if errors.Is(err, repository.ErrActiveTaskLimit) {
		return nil
	}
	if err != nil {
		return s.batchUserError(job, err)
	}
	s.recordActivity(job.UserID, "task", 1)
	s.wakeTaskDispatcher()
	return nil
}

func (s *Service) advanceBatchProduction(job model.BatchRedrawJob, settings BatchRedrawSettings) error {
	_, row, err := s.dramaForUser(job.UserID, job.ProjectID)
	if err != nil {
		return s.batchUserError(job, err)
	}
	if job.RetryProduction {
		if _, err := s.RetryFailedDrama(job.UserID, job.ProjectID, "all"); err != nil {
			return s.batchUserError(job, err)
		}
		return s.repo.UpdateBatchRedrawJob(job, map[string]any{"retry_production": false, "status": model.BatchRedrawRunning})
	}
	if row.Status == model.DramaStatusPaused && row.PauseReason == batchRedrawQueuePause {
		return s.batchUserError(job, s.resumeDrama(row))
	}
	if row.Status == model.DramaStatusPaused && row.PauseReason != "" {
		return s.failBatchRedraw(job, row.PauseReason)
	}
	episode, err := s.repo.DramaEpisode(job.ProjectID, job.EpisodeID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return s.failBatchRedraw(job, "本条任务关联的剧集已被删除")
	}
	if err != nil {
		return err
	}
	if episode.Stage == model.DramaEpisodeDone && !episode.FinalStale {
		return s.completeBatchRedraw(job, episode.FinalResourceID)
	}
	if episode.Stage == model.DramaEpisodeRender {
		if settings.ExportFilm {
			if job.Stage != "render" {
				if err := s.repo.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawRunning, "stage": "render"}); err != nil {
					return err
				}
				job.Stage = "render"
			}
			return s.advanceBatchRender(job, episode)
		}
		return s.completeBatchRedraw(job, "")
	}
	if row.Status == model.DramaStatusPaused {
		return s.updateBatchRedrawStatus(job, model.BatchRedrawReview)
	}
	summary, err := s.DramaSummary(job.UserID, job.ProjectID)
	if err != nil {
		return err
	}
	if summary.InboxFailureCount > 0 && summary.JobCounts[model.DramaJobRunning]+summary.JobCounts[model.DramaJobQueued] == 0 {
		for _, item := range summary.Inbox {
			if item.Severity == "error" {
				return s.failBatchRedraw(job, firstNonEmpty(item.Detail, item.Title, "剧集制作失败"))
			}
		}
	}
	if episode.Stage == model.DramaEpisodeReview && settings.Review == "manual" && !episode.Approved {
		return s.updateBatchRedrawStatus(job, model.BatchRedrawReview)
	}
	return s.updateBatchRedrawStatus(job, model.BatchRedrawRunning)
}

func (s *Service) updateBatchRedrawStatus(job model.BatchRedrawJob, status string) error {
	if job.Status == status {
		return nil
	}
	return s.repo.UpdateBatchRedrawJob(job, map[string]any{"status": status})
}

func (s *Service) completeBatchRedraw(job model.BatchRedrawJob, resourceID string) error {
	return s.repo.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawComplete, "stage": "archive", "error": "", "final_resource_id": resourceID})
}

func (s *Service) advanceBatchRender(job model.BatchRedrawJob, episode *model.DramaEpisode) error {
	if job.RenderTaskID != "" {
		task, err := s.repo.TaskForUser(job.UserID, job.RenderTaskID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return s.failBatchRedraw(job, "合成作业已被删除，可只重跑失败任务")
		}
		if err != nil || !batchTaskTerminal(task) {
			return err
		}
		if task.Status != model.TaskStatusSucceeded {
			return s.failBatchRedraw(job, firstNonEmpty(task.Error, "成片合成失败"))
		}
		var output timelineRenderResult
		if err := json.Unmarshal([]byte(task.ResultJSON), &output); err != nil || output.ResourceID == "" {
			return s.failBatchRedraw(job, "合成作业没有返回可下载的成片")
		}
		if _, err := s.SaveDramaFinal(job.UserID, job.ProjectID, job.EpisodeID, SaveDramaFinalRequest{ResourceID: output.ResourceID, Revision: &job.RenderRevision}); err != nil {
			return s.batchUserError(job, err)
		}
		return s.completeBatchRedraw(job, output.ResourceID)
	}
	plan, err := s.planDramaDelivery(job.UserID, job.ProjectID, job.EpisodeID, "", true)
	if err != nil {
		return s.batchUserError(job, err)
	}
	if len(plan.Media) == 0 || plan.Preview.MissingSegments > 0 || plan.Preview.StaleSegments > 0 {
		return s.failBatchRedraw(job, "存在缺失或过期视频段，更新剧集素材后可重新合成")
	}
	timeline := renderProject{Version: 2, Width: plan.Width, Height: plan.Height, Tracks: []renderTrack{{ID: "video", Kind: "video"}, {ID: "subtitles", Kind: "subtitle"}}}
	for _, media := range plan.Media {
		clip := renderClip{ID: media.Resource.ID, Kind: "video", TrackID: "video", StartMs: timeline.DurationMs, DurationMs: media.Clip.DurationUs / 1000,
			SourceDurationMs: media.Clip.SourceDurationUs / 1000, Volume: 1}
		clip.DirectMedia = &struct {
			ID         string `json:"id"`
			Kind       string `json:"kind"`
			StorageKey string `json:"storageKey"`
		}{ID: media.Resource.ID, Kind: "video", StorageKey: "resource:" + media.Resource.ID}
		timeline.Clips = append(timeline.Clips, clip)
		timeline.DurationMs += clip.DurationMs
	}
	for _, caption := range plan.Captions {
		timeline.Clips = append(timeline.Clips, renderClip{Kind: "subtitle", TrackID: "subtitles", Text: caption.Text, StartMs: caption.StartUs / 1000, DurationMs: caption.DurationUs / 1000})
	}
	task, err := s.CreateTimelineRenderTask(job.UserID, TimelineRenderCreateRequest{ProjectID: job.ProjectID, Timeline: timeline, prepareOnly: true})
	if err != nil {
		return s.batchUserError(job, err)
	}
	return s.attachBatchTask(job, task, nil, map[string]any{"status": model.BatchRedrawRunning, "stage": "render", "render_task_id": task.ID, "render_revision": episode.Revision})
}
