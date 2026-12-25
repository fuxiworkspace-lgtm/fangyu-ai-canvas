package app

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"math"
	"strings"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"
)

func (s *Service) tickVideoRemake(ctx context.Context) {
	if ctx.Err() != nil || s.IsDraining() {
		return
	}
	if enabled, err := s.FeatureEnabled(FeatureVideoWorkbench); err != nil || !enabled {
		return
	}
	if enabled, err := s.FeatureEnabled(FeatureShortDrama); err != nil || !enabled {
		return
	}
	pending, err := s.repo.PendingVideoRemakes()
	if err != nil {
		slog.Warn("video remake queue read failed", "error", err)
		return
	}
	for _, candidate := range pending {
		if ctx.Err() != nil {
			return
		}
		err := s.withVideoRemakeLock(ctx, candidate.ID, func() error {
			work, err := s.repo.VideoRemakeWork(candidate.UserID, candidate.ID)
			if err != nil || work.Status != model.VideoRemakeAnalyzing {
				return err
			}
			return s.advanceVideoRemake(work)
		})
		var busy *AppError
		if err != nil && !(errors.As(err, &busy) && busy.Status == 409) {
			slog.Warn("video remake could not advance", "work", candidate.ID, "error", err)
		}
	}
}

func (s *Service) advanceVideoRemake(work model.VideoRemakeWork) error {
	sources, err := s.repo.VideoRemakeSources(work.UserID, work.ID)
	if err != nil {
		return err
	}
	if len(sources) != work.EpisodeCount || len(sources) == 0 {
		return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeFailed, "error": "源视频记录缺失，请重新提交"})
	}
	var settings BatchRedrawSettings
	if err := json.Unmarshal([]byte(sources[0].SettingsJSON), &settings); err != nil {
		return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeFailed, "error": "作品拆解设置无法读取，请重新提交"})
	}
	chapters := make([]DramaChapterInput, 0, len(sources))
	var message string
	var remaining int64
	for _, source := range sources {
		switch source.Status {
		case model.BatchRedrawQueued, model.BatchRedrawRunning:
			return s.advanceBatchAnalysis(source, settings)
		case model.BatchRedrawFailed:
			message = firstNonEmpty(message, source.Error, "有源视频拆解失败")
		case model.BatchRedrawComplete:
			chapters = append(chapters, DramaChapterInput{Title: source.Title, Text: source.StoryboardJSON})
			remaining += settings.BudgetMicrocredits - source.AnalysisSpent
		}
	}
	if len(chapters) != len(sources) {
		return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeFailed, "error": firstNonEmpty(message, "没有完整的分镜结果")})
	}
	if settings.RemakeLayout == "whole" {
		return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeReviewCuts, "error": ""})
	}
	return s.saveVideoRemakeChapters(work, settings, chapters, remaining)
}

func (s *Service) saveVideoRemakeChapters(work model.VideoRemakeWork, settings BatchRedrawSettings, chapters []DramaChapterInput, remaining int64) error {
	settings.Models = DramaModels{}
	creation, err := s.prepareVideoRemakeDraft(work, settings, chapters, remaining)
	if err != nil {
		var problem *AppError
		if errors.As(err, &problem) && problem.Status < 500 {
			return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeFailed, "error": problem.Message})
		}
		return err
	}
	err = s.repo.Transaction(func(tx *repository.Repository) error {
		if err := tx.CreateDramaProject(&creation.project, creation.chapters, &creation.production, creation.episodes...); err != nil {
			return err
		}
		return tx.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeReady, "project_id": creation.project.ID, "episode_count": len(chapters), "error": ""})
	})
	if errors.Is(err, repository.ErrProjectNameConflict) {
		return s.repo.UpdateVideoRemake(work, map[string]any{"status": model.VideoRemakeFailed, "error": "关联短剧名称已被占用，请更改该短剧的名称后重试"})
	}
	return err
}

func (s *Service) recordVideoRemakeAnalysis(job model.BatchRedrawJob, text string, shots []production.ScriptShot, seconds int, spent int64) error {
	var result remakeStoryboard
	if payload, err := production.ExtractJSONObject(text); err == nil {
		var fields struct {
			Relationships []string `json:"relationships"`
		}
		var cutHints struct {
			EpisodeStarts []int `json:"episodeStarts"`
		}
		if json.Unmarshal([]byte(payload), &cutHints) == nil {
			result.EpisodeStarts = validRemakeSuggestions(cutHints.EpisodeStarts, len(shots))
		}
		if json.Unmarshal([]byte(payload), &fields) == nil {
			for _, relation := range fields.Relationships[:min(len(fields.Relationships), 40)] {
				if relation = strings.TrimSpace(relation); relation != "" {
					result.Relationships = append(result.Relationships, truncateRunes(relation, 200))
				}
			}
		}
	}
	segment, elapsed := 0, 0.0
	for index := range shots {
		shot := &shots[index]
		shot.DurationSeconds = math.Round(shot.DurationSeconds*1000) / 1000
		if shot.DurationSeconds > float64(seconds) {
			return s.failBatchAnalysis(job, spent, "模型返回的单镜时长超出设置，请重试拆解")
		}
		if index > 0 && (shot.Scene != shots[index-1].Scene || elapsed+shot.DurationSeconds > float64(seconds)+0.000001) {
			segment++
			elapsed = 0
		}
		shot.SourceSegment = "剧情段 " + itoa(segment+1)
		elapsed += shot.DurationSeconds
	}
	result.Shots = shots
	encoded, err := json.Marshal(result)
	if err != nil {
		return err
	}
	if utf8Len := len([]rune(string(encoded))); utf8Len > dramaMaxChapterRunes {
		return s.failBatchAnalysis(job, spent, "分镜结果超出单集上限，请缩短原视频后重新提交")
	}
	if _, err := production.ParsePassthroughStoryboard(string(encoded)); err != nil {
		return s.failBatchAnalysis(job, spent, "分镜校验失败："+err.Error())
	}
	return s.repo.UpdateBatchRedrawJob(job, map[string]any{"status": model.BatchRedrawComplete, "stage": "storyboard", "analysis_spent": spent, "storyboard_json": string(encoded)})
}
