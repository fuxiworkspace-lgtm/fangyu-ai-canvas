package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"

	"gorm.io/gorm"
)

const videoRemakeMaxEpisodes = 20

type CreateVideoRemakeRequest struct {
	Layout             string              `json:"layout"`
	Genre              string              `json:"genre"`
	SubmissionID       string              `json:"submissionId"`
	Name               string              `json:"name"`
	Sources            []BatchRedrawSource `json:"sources"`
	Model              DramaModelChoice    `json:"model"`
	AspectRatio        string              `json:"aspectRatio"`
	SegmentSeconds     int                 `json:"segmentSeconds"`
	BudgetMicrocredits int64               `json:"budgetMicrocredits"`
}

type ImportVideoRemakeRequest struct {
	SubmissionID string             `json:"submissionId"`
	Name         string             `json:"name"`
	Manifest     dramaAssetManifest `json:"manifest"`
}

type VideoRemakeSourceView struct {
	model.BatchRedrawJob
	Storyboard json.RawMessage `json:"storyboard,omitempty"`
}

type VideoRemakeDetail struct {
	Layout  string                  `json:"layout,omitempty"`
	Genre   string                  `json:"genre,omitempty"`
	Work    model.VideoRemakeWork   `json:"work"`
	Sources []VideoRemakeSourceView `json:"sources"`
	Drama   *DramaSummary           `json:"drama,omitempty"`
}

func (s *Service) VideoRemakeList(userID string, page int) (map[string]any, error) {
	works, total, err := s.repo.VideoRemakeWorks(userID, page)
	return map[string]any{"works": works, "total": total}, err
}

func (s *Service) VideoRemakeDetail(userID, id string) (VideoRemakeDetail, error) {
	work, err := s.repo.VideoRemakeWork(userID, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return VideoRemakeDetail{}, NotFound("视频复刻作品不存在")
	}
	if err != nil {
		return VideoRemakeDetail{}, err
	}
	rows, err := s.repo.VideoRemakeSources(userID, id)
	if err != nil {
		return VideoRemakeDetail{}, err
	}
	result := VideoRemakeDetail{Work: work, Sources: make([]VideoRemakeSourceView, 0, len(rows))}
	for _, row := range rows {
		result.Sources = append(result.Sources, VideoRemakeSourceView{BatchRedrawJob: row, Storyboard: json.RawMessage(row.StoryboardJSON)})
	}
	if len(rows) > 0 {
		var settings BatchRedrawSettings
		if err := json.Unmarshal([]byte(rows[0].SettingsJSON), &settings); err != nil {
			return VideoRemakeDetail{}, err
		}
		result.Layout, result.Genre = settings.RemakeLayout, settings.RemakeGenre
	}
	if work.ProjectID != "" {
		if _, err := s.repo.ProjectForUser(userID, work.ProjectID); errors.Is(err, gorm.ErrRecordNotFound) {
			result.Work.Error = "关联的短剧已删除"
			result.Work.ProjectID = ""
		} else if err != nil {
			return VideoRemakeDetail{}, err
		} else {
			drama, err := s.DramaSummary(userID, work.ProjectID)
			if err != nil {
				return VideoRemakeDetail{}, err
			}
			result.Drama = &drama
		}
	}
	return result, nil
}

func validateVideoRemakeIdentity(name, submission string, count int) error {
	if strings.TrimSpace(name) == "" || utf8.RuneCountInString(strings.TrimSpace(name)) > 60 {
		return BadAuthRequest("请填写 1–60 字的作品名称")
	}
	if len(submission) < 16 || len(submission) > 64 || count < 1 || count > videoRemakeMaxEpisodes {
		return BadAuthRequest("每部作品需要 1–20 集，每个源视频对应一集")
	}
	return nil
}

func (s *Service) CreateVideoRemake(ctx context.Context, userID string, req CreateVideoRemakeRequest) (model.VideoRemakeWork, error) {
	if err := validateVideoRemakeIdentity(req.Name, req.SubmissionID, len(req.Sources)); err != nil {
		return model.VideoRemakeWork{}, err
	}
	if !slices.Contains([]string{"", "auto", "single", "whole", "episodes"}, req.Layout) ||
		((req.Layout == "whole" || req.Layout == "single") && len(req.Sources) != 1) {
		return model.VideoRemakeWork{}, BadAuthRequest("请选择与原片数量相符的分集方式")
	}
	if !slices.Contains([]string{"", "短剧", "电影", "其他"}, req.Genre) {
		return model.VideoRemakeWork{}, BadAuthRequest("不支持的作品类型")
	}
	return s.submitVideoRemake(ctx, userID, req.SubmissionID, func() (model.VideoRemakeWork, error) {
		catalog, err := s.BatchRedrawOptions(userID)
		if err != nil {
			return model.VideoRemakeWork{}, err
		}
		index := slices.IndexFunc(catalog.Options["text"], func(option DramaModelOption) bool { return dramaSameChoice(option.Choice, req.Model) })
		if index < 0 {
			return model.VideoRemakeWork{}, BadAuthRequest("请选择支持视频输入的文本模型")
		}
		choice := catalog.Options["text"][index].Choice
		settings := videoRemakeSettings(req.AspectRatio, req.SegmentSeconds, req.BudgetMicrocredits)
		settings.Models.Text = choice
		if err := settings.validate(); err != nil {
			return model.VideoRemakeWork{}, err
		}
		settings.RemakeLayout, settings.RemakeGenre = req.Layout, req.Genre
		now := time.Now()
		work := model.VideoRemakeWork{ID: newID(), UserID: userID, SubmissionID: req.SubmissionID, Name: strings.TrimSpace(req.Name),
			Status: model.VideoRemakeAnalyzing, Origin: "video", ModelLabel: firstNonEmpty(choice.Label, choice.ModelKey, choice.LogicalModelID), EpisodeCount: len(req.Sources), CreatedAt: now, UpdatedAt: now}
		jobs := make([]model.BatchRedrawJob, 0, len(req.Sources))
		seen := map[string]bool{}
		for index, source := range req.Sources {
			resource, err := s.repo.ResourceForUser(userID, source.ResourceID)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return work, err
			}
			if resource == nil || resource.Status != model.ResourceStatusReady || resource.Kind != "video" || !strings.HasPrefix(resource.MimeType, "video/") {
				return work, NotFound(fmt.Sprintf("第 %d 集的源视频不存在或尚未上传完成", index+1))
			}
			if seen[resource.ID] {
				return work, BadAuthRequest("同一部作品不能重复添加同一条视频")
			}
			seen[resource.ID] = true
			if settings.RemakeLayout == "auto" {
				settings.RemakeLayout = "episodes"
				if len(req.Sources) == 1 {
					settings.RemakeLayout = "single"
					if resource.DurationMs > 15*60*1000 {
						settings.RemakeLayout = "whole"
					}
				}
			}
			encoded, err := json.Marshal(settings)
			if err != nil {
				return work, err
			}
			created := now.Add(time.Duration(index) * time.Microsecond)
			jobs = append(jobs, model.BatchRedrawJob{ID: newID(), RemakeID: work.ID, SubmissionID: "remake-" + work.ID, UserID: userID,
				SourceID: resource.ID, Title: truncateRunes(firstNonEmpty(source.Name, fmt.Sprintf("第 %d 集", index+1)), 60),
				Status: model.BatchRedrawQueued, Stage: "analysis", SettingsJSON: string(encoded), CreatedAt: created, UpdatedAt: created})
		}
		err = s.repo.Transaction(func(tx *repository.Repository) error {
			if err := tx.CreateVideoRemake(&work); err != nil {
				return err
			}
			return tx.CreateBatchRedrawJobs(jobs)
		})
		return work, err
	})
}

func videoRemakeSettings(ratio string, seconds int, budget int64) BatchRedrawSettings {
	return BatchRedrawSettings{AspectRatio: ratio, SegmentSeconds: seconds, BudgetMicrocredits: budget,
		Review: "manual", Plot: "preserve", Dialogue: "preserve"}
}

func (s *Service) submitVideoRemake(ctx context.Context, userID, submission string, create func() (model.VideoRemakeWork, error)) (work model.VideoRemakeWork, err error) {
	if s.IsDraining() {
		return work, NewAppError(503, "服务正在维护，请稍后重试")
	}
	err = s.withVideoRemakeLock(ctx, "submit:"+userID, func() error {
		work, err = s.repo.VideoRemakeSubmission(userID, submission)
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		work, err = create()
		return err
	})
	if err == nil {
		s.wakeDramaScheduler()
	}
	return work, err
}

func (s *Service) withVideoRemakeLock(ctx context.Context, key string, fn func() error) error {
	release, acquired, err := s.coordinator.Acquire(ctx, "video-remake:"+key, 1, dramaLeaseTTL)
	if err != nil {
		return err
	}
	if !acquired {
		return NewAppError(409, "作品正在更新，请稍后重试")
	}
	defer release()
	return fn()
}

func (s *Service) RetryVideoRemake(ctx context.Context, userID, id string) error {
	return s.withVideoRemakeLock(ctx, id, func() error {
		work, err := s.repo.VideoRemakeWork(userID, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return NotFound("视频复刻作品不存在")
		}
		if err != nil {
			return err
		}
		if work.Status != model.VideoRemakeFailed {
			return BadAuthRequest("当前没有可重试的拆解任务")
		}
		sources, err := s.repo.VideoRemakeSources(userID, id)
		if err != nil {
			return err
		}
		err = s.repo.Transaction(func(tx *repository.Repository) error {
			for _, source := range sources {
				if source.Status == model.BatchRedrawFailed {
					if err := tx.UpdateBatchRedrawJob(source, map[string]any{"status": model.BatchRedrawQueued, "analysis_task_id": "", "error": ""}); err != nil {
						return err
					}
				}
			}
			return tx.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeAnalyzing, "error": ""})
		})
		if err == nil {
			s.wakeDramaScheduler()
		}
		return err
	})
}

func (s *Service) prepareVideoRemakeDraft(work model.VideoRemakeWork, settings BatchRedrawSettings, chapters []DramaChapterInput, budget int64) (*dramaCreation, error) {
	source, err := json.Marshal(map[string]any{"storyboardSheets": chapters})
	if err != nil {
		return nil, err
	}
	dramaSettings := settings.dramaSettings()
	dramaSettings.Passthrough = true
	dramaSettings.MediaMode = DramaMediaManual
	// The suffix leaves the preferred title readable and gives each independent work a stable unique project name.
	name := work.Name + " · " + work.ID[:8]
	return s.prepareDramaCreation(work.UserID, work.ID, CreateDramaRequest{Name: name, SourceFormat: production.SourceStoryboard,
		Settings: dramaSettings, BudgetMicrocredits: budget, Chapters: chapters, Draft: &DramaDraftForm{SourceText: string(source)}})
}
