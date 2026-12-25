package app

import (
	"context"
	"encoding/json"
	"errors"
	"slices"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"

	"gorm.io/gorm"
)

type remakeStoryboard struct {
	Shots         []production.ScriptShot `json:"shots"`
	Relationships []string                `json:"relationships,omitempty"`
	EpisodeStarts []int                   `json:"episodeStarts,omitempty"`
}

// Cut positions are one-based first-shot numbers. Shot 1 always starts the first episode.
func validRemakeSuggestions(starts []int, shotCount int) []int {
	result := slices.Clone(starts)
	slices.Sort(result)
	result = slices.DeleteFunc(slices.Compact(result), func(n int) bool { return n < 2 || n > shotCount })
	return result[:min(len(result), videoRemakeMaxEpisodes-1)]
}

func (s *Service) ConfirmVideoRemakeCuts(ctx context.Context, userID, id string, starts []int) error {
	return s.withVideoRemakeLock(ctx, id, func() error {
		work, err := s.repo.VideoRemakeWork(userID, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return NotFound("视频复刻作品不存在")
		}
		if err != nil {
			return err
		}
		if work.Status == model.VideoRemakeReady {
			return nil
		}
		if work.Status != model.VideoRemakeReviewCuts {
			return BadAuthRequest("作品尚未到确认切点阶段")
		}
		sources, err := s.repo.VideoRemakeSources(userID, id)
		if err != nil {
			return err
		}
		if len(sources) != 1 {
			return BadAuthRequest("整部原片记录不完整")
		}
		source := sources[0]
		var board remakeStoryboard
		if err := json.Unmarshal([]byte(source.StoryboardJSON), &board); err != nil {
			return err
		}
		var settings BatchRedrawSettings
		if err := json.Unmarshal([]byte(source.SettingsJSON), &settings); err != nil {
			return err
		}
		if len(board.Shots) == 0 || !slices.Equal(starts, validRemakeSuggestions(starts, len(board.Shots))) {
			return BadAuthRequest("切点必须按镜头先后排列，最多可分为20集")
		}
		chapters := make([]DramaChapterInput, 0, len(starts)+1)
		from := 0
		for i, start := range append(slices.Clone(starts), len(board.Shots)+1) {
			part, err := json.Marshal(remakeStoryboard{Shots: board.Shots[from : start-1]})
			if err != nil {
				return err
			}
			chapters = append(chapters, DramaChapterInput{Title: "第 " + itoa(i+1) + " 集", Text: string(part)})
			from = start - 1
		}
		return s.saveVideoRemakeChapters(work, settings, chapters, settings.BudgetMicrocredits-source.AnalysisSpent)
	})
}
