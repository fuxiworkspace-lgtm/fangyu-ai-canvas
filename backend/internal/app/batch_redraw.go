package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"

	"gorm.io/gorm"
)

const batchRedrawQueuePause = "批量转绘队列已暂停"

type BatchRedrawSettings struct {
	RemakeLayout       string      `json:"remakeLayout,omitempty"`
	RemakeGenre        string      `json:"remakeGenre,omitempty"`
	Series             string      `json:"series"`
	Style              string      `json:"style"`
	Region             string      `json:"region"`
	Language           string      `json:"language"`
	AspectRatio        string      `json:"aspectRatio"`
	SegmentSeconds     int         `json:"segmentSeconds"`
	BudgetMicrocredits int64       `json:"budgetMicrocredits"`
	Review             string      `json:"review"`
	Plot               string      `json:"plot"`
	Dialogue           string      `json:"dialogue"`
	Models             DramaModels `json:"models"`
	ExportFilm         bool        `json:"exportFilm"`
	ExportDraft        bool        `json:"exportDraft"`
}

type BatchRedrawSource struct {
	ResourceID string `json:"resourceId"`
	Name       string `json:"name"`
}

type CreateBatchRedrawRequest struct {
	SubmissionID string              `json:"submissionId"`
	Sources      []BatchRedrawSource `json:"sources"`
	Settings     BatchRedrawSettings `json:"settings"`
}

type BatchRedrawView struct {
	Jobs         []model.BatchRedrawJob `json:"jobs"`
	Counts       map[string]int64       `json:"counts"`
	Paused       bool                   `json:"paused"`
	LibraryCount int64                  `json:"libraryCount,omitempty"`
}

func (s *Service) BatchRedrawOptions(userID string) (DramaModelCatalog, error) {
	catalog, err := s.DramaModelCatalog(userID)
	if err != nil {
		return catalog, err
	}
	access, err := s.userGroupAccess(userID)
	if err != nil {
		return catalog, err
	}
	textOptions := []DramaModelOption{}
	for _, option := range catalog.Options["text"] {
		if s.batchTextReadsVideo(access, option.Choice) {
			textOptions = append(textOptions, option)
		}
	}
	catalog.Options["text"] = textOptions
	videoOptions := []DramaModelOption{}
	for _, option := range catalog.Options["video"] {
		profile, err := s.dramaVideoProfile(option.Choice)
		if err == nil && profile.continuityIssue(DramaSettings{VideoContinuity: DramaContinuityParallel}) == "" {
			videoOptions = append(videoOptions, option)
		}
	}
	catalog.Options["video"] = videoOptions
	catalog.Defaults.Video = DramaModelChoice{}
	if len(videoOptions) > 0 {
		catalog.Defaults.Video = videoOptions[0].Choice
	}
	catalog.Defaults.Text = DramaModelChoice{}
	if len(textOptions) > 0 {
		catalog.Defaults.Text = textOptions[0].Choice
	}
	return catalog, nil
}

func (s *Service) batchTextReadsVideo(access *userGroupAccess, choice DramaModelChoice) bool {
	intent := ModelRequestIntent{Capability: "text", Operation: "text", Inputs: map[string]int{"video": 1}}
	if choice.LogicalModelID != "" {
		_, err := s.ResolveLogicalModel(access, choice.LogicalModelID, intent)
		return err == nil
	}
	row, err := s.repo.ChannelModelByKey(choice.ChannelID, choice.ModelKey)
	if err != nil {
		return false
	}
	config, err := normalizedChannelModelCapability(row, s.protocolRegistry())
	if err != nil {
		return false
	}
	spec, err := CapabilitySpecFromModelCapabilityConfig(config, row.Capability)
	return err == nil && MatchCapability(spec, intent).Matched
}

func (settings BatchRedrawSettings) validate() error {
	if utf8.RuneCountInString(strings.TrimSpace(settings.Series)) > 60 || !production.ValidAspectRatio(settings.AspectRatio) {
		return BadAuthRequest("剧名最多 60 字，请选择有效成片比例")
	}
	if settings.SegmentSeconds < production.MinSegmentSeconds || settings.SegmentSeconds > production.MaxSegmentSeconds || settings.BudgetMicrocredits < 1 || settings.BudgetMicrocredits > 1_000_000_000_000 {
		return BadAuthRequest("每段时长需在 4–60 秒之间，每条视频的预算需大于 0 且不超过 100 万积分")
	}
	if !slices.Contains([]string{"auto", "manual", "skip"}, settings.Review) || !slices.Contains([]string{"preserve", "adapt"}, settings.Plot) || !slices.Contains([]string{"preserve", "localize", "shorten"}, settings.Dialogue) {
		return BadAuthRequest("请选择有效的剧本检查、剧情和台词处理方式")
	}
	if settings.Dialogue == "preserve" && settings.Language != "" {
		return BadAuthRequest("修改台词语言时，请选择本地化或缩短改写")
	}
	for _, value := range []string{settings.Style, settings.Region, settings.Language} {
		if utf8.RuneCountInString(value) > 80 {
			return BadAuthRequest("风格、地区和语言最多 80 字")
		}
	}
	return nil
}

func (s *Service) validateBatchModels(userID string, settings *BatchRedrawSettings) error {
	catalog, err := s.BatchRedrawOptions(userID)
	if err != nil {
		return err
	}
	for _, capability := range dramaCapabilities {
		choice := settings.Models.choice(capability)
		options := catalog.Options[capability]
		index := slices.IndexFunc(options, func(option DramaModelOption) bool { return dramaSameChoice(choice, option.Choice) })
		if index < 0 {
			return BadAuthRequest("请选择已启用且兼容的" + map[string]string{"text": "视频理解", "image": "参考图", "video": "视频生成"}[capability] + "模型")
		}
		setDramaModelChoice(&settings.Models, capability, options[index].Choice)
	}
	// Only the three models selected in this workbench can be used by a batch.
	settings.Models = DramaModels{Text: settings.Models.Text, Image: settings.Models.Image, Video: settings.Models.Video}
	dramaSettings := settings.dramaSettings()
	if err := s.validateDramaVideoSettings(dramaSettings); err != nil {
		return err
	}
	profile, err := s.dramaVideoProfile(settings.Models.Video)
	if err != nil {
		return err
	}
	if production.SnapVideoSeconds(int64(settings.SegmentSeconds)*1000, profile.Durations) != settings.SegmentSeconds {
		return BadAuthRequest("所选视频模型不支持该单段时长，请调整时长或更换模型")
	}
	return nil
}

func (settings BatchRedrawSettings) dramaSettings() DramaSettings {
	result := defaultDramaSettingsPreset().NewCreationRequest().Settings
	result.AspectRatio, result.StyleName, result.StylePrompt = settings.AspectRatio, settings.Style, settings.Style
	result.Language = settings.Language
	result.Storyboard.SegmentMode, result.Storyboard.SegmentSeconds = production.SegmentFixed, settings.SegmentSeconds
	result.Models, result.MediaMode = settings.Models, DramaMediaAuto
	result.StrictBudget = true
	result.ReviewMode = DramaReviewAuto
	if settings.Review == "manual" {
		result.ReviewMode = DramaReviewEvery
	}
	result.VideoContinuity = DramaContinuityParallel
	result.WorldNotes = settings.direction()
	return result
}

func (s *Service) BatchRedraw(userID string, page int, filter string) (BatchRedrawView, error) {
	queue, err := s.repo.BatchRedrawQueue(userID)
	if err != nil {
		return BatchRedrawView{}, err
	}
	view := BatchRedrawView{Paused: queue.Paused}
	switch filter {
	case "archive":
		view.Jobs, err = s.repo.BatchRedrawJobs(userID, 30, (page-1)*30, model.BatchRedrawComplete)
	case "library":
		view.Jobs, view.LibraryCount, err = s.repo.BatchRedrawLibrary(userID, 30, (page-1)*30)
	case "":
		view.Jobs, err = s.repo.BatchRedrawJobs(userID, 30, (page-1)*30)
	default:
		return view, BadAuthRequest("无效的队列筛选")
	}
	if err != nil {
		return view, err
	}
	view.Counts, err = s.repo.BatchRedrawCounts(userID)
	return view, err
}

func (s *Service) withBatchRedrawQueue(ctx context.Context, userID string, run func() error) error {
	release, acquired, err := s.coordinator.Acquire(ctx, "batch-redraw:"+userID, 1, 2*time.Minute)
	if err != nil {
		return err
	}
	if !acquired {
		return NewAppError(http.StatusConflict, "队列正在更新，请稍后重试")
	}
	defer release()
	return run()
}

func (s *Service) CreateBatchRedraw(ctx context.Context, userID string, req CreateBatchRedrawRequest) error {
	if s.IsDraining() {
		return NewAppError(http.StatusServiceUnavailable, "服务正在维护，请稍后重试")
	}
	if len(req.Sources) < 1 || len(req.Sources) > 20 || len(req.SubmissionID) < 16 || len(req.SubmissionID) > 64 {
		return BadAuthRequest("每批请选择 1–20 条源视频")
	}
	return s.withBatchRedrawQueue(ctx, userID, func() error {
		exists, err := s.repo.HasBatchRedrawSubmission(userID, req.SubmissionID)
		if err != nil || exists {
			return err
		}
		if err := req.Settings.validate(); err != nil {
			return err
		}
		if err := s.validateBatchModels(userID, &req.Settings); err != nil {
			return err
		}
		settings, err := json.Marshal(req.Settings)
		if err != nil {
			return err
		}
		now := time.Now()
		seen := map[string]bool{}
		jobs := make([]model.BatchRedrawJob, 0, len(req.Sources))
		for i, source := range req.Sources {
			resource, err := s.repo.ResourceForUser(userID, source.ResourceID)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if resource == nil || resource.Status != model.ResourceStatusReady || resource.Kind != "video" {
				return NotFound("第 " + itoa(i+1) + " 条源视频不存在或尚未上传完成")
			}
			if seen[resource.ID] {
				return BadAuthRequest("同一批次不能重复添加同一条源视频")
			}
			seen[resource.ID] = true
			createdAt := now.Add(time.Duration(i) * time.Microsecond)
			jobs = append(jobs, model.BatchRedrawJob{ID: newID(), UserID: userID, SubmissionID: req.SubmissionID,
				SourceID: resource.ID, Title: truncateRunes(firstNonEmpty(source.Name, "视频 "+itoa(i+1)), 120),
				Series: firstNonEmpty(req.Settings.Series, "未分组"), Status: model.BatchRedrawQueued, Stage: "analysis",
				SettingsJSON: string(settings), ExportDraft: req.Settings.ExportDraft, CreatedAt: createdAt, UpdatedAt: createdAt})
		}
		if err := s.repo.CreateBatchRedrawJobs(jobs); err != nil {
			return err
		}
		s.wakeDramaScheduler()
		return nil
	})
}

func (s *Service) ControlBatchRedraw(ctx context.Context, userID, action string) error {
	return s.withBatchRedrawQueue(ctx, userID, func() error {
		var err error
		switch action {
		case "pause":
			err = s.pauseBatchRedraw(userID)
		case "resume":
			err = s.repo.SetBatchRedrawPaused(userID, false)
		case "recover":
			// All child tasks remain attached to the persisted job. The task worker
			// reconciles expired leases. Waking the scheduler must never reset them.
			s.wakeTaskDispatcher()
		case "retry-failed":
			err = s.retryBatchRedraw(userID)
		default:
			return BadAuthRequest("无效的队列操作")
		}
		if err == nil {
			s.wakeDramaScheduler()
		}
		return err
	})
}

func (s *Service) pauseBatchRedraw(userID string) error {
	return s.repo.Transaction(func(tx *repository.Repository) error {
		if err := tx.SetBatchRedrawPaused(userID, true); err != nil {
			return err
		}
		jobs, err := tx.BatchRedrawJobs(userID, 0, 0, model.BatchRedrawRunning, model.BatchRedrawReview)
		if err != nil {
			return err
		}
		for _, job := range jobs {
			if job.ProjectID == "" {
				continue
			}
			status, err := tx.DramaProductionStatusForUpdate(job.ProjectID)
			if errors.Is(err, gorm.ErrRecordNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			if status == model.DramaStatusRunning {
				if err := tx.UpdateDramaProduction(job.ProjectID, map[string]any{"status": model.DramaStatusPaused, "pause_reason": batchRedrawQueuePause}); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

func (s *Service) retryBatchRedraw(userID string) error {
	return s.repo.Transaction(func(tx *repository.Repository) error {
		jobs, err := tx.BatchRedrawJobs(userID, 0, 0, model.BatchRedrawFailed)
		if err != nil {
			return err
		}
		for _, job := range jobs {
			fields := map[string]any{"status": model.BatchRedrawQueued, "error": ""}
			switch job.Stage {
			case "analysis":
				fields["analysis_task_id"] = ""
			case "production":
				fields["retry_production"] = true
			case "render":
				fields["render_task_id"] = ""
			}
			if err := tx.UpdateBatchRedrawJob(job, fields); err != nil {
				return err
			}
		}
		return nil
	})
}
