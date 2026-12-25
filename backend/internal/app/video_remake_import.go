package app

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
	"yingce/backend/internal/repository"
)

// ImportVideoRemake rebuilds a draft from FZ's package manifest. All structure
// is checked before creating the work. Archive media never becomes a URL input.
func (s *Service) ImportVideoRemake(ctx context.Context, userID string, req ImportVideoRemakeRequest) (model.VideoRemakeWork, error) {
	manifest := req.Manifest
	name := firstNonEmpty(req.Name, manifest.Drama.Name)
	if err := validateVideoRemakeIdentity(name, req.SubmissionID, len(manifest.Episodes)); err != nil {
		return model.VideoRemakeWork{}, err
	}
	if manifest.Format != DramaAssetPackageFormat || manifest.Version != dramaAssetPackageVersion || !production.ValidAspectRatio(manifest.Drama.AspectRatio) || len(manifest.Cast) > 500 {
		return model.VideoRemakeWork{}, BadAuthRequest("请选择含剧集分镜和有效画幅的 FZ漫场短剧资产包")
	}
	return s.submitVideoRemake(ctx, userID, req.SubmissionID, func() (model.VideoRemakeWork, error) {
		now := time.Now()
		work := model.VideoRemakeWork{ID: newID(), UserID: userID, SubmissionID: req.SubmissionID, Name: strings.TrimSpace(name),
			Status: model.VideoRemakeReady, Origin: "package", EpisodeCount: len(manifest.Episodes), CreatedAt: now, UpdatedAt: now}
		chapters, err := videoRemakePackageChapters(manifest)
		if err != nil {
			return work, err
		}
		budget := 30_000_000 * int64(len(chapters))
		settings := videoRemakeSettings(manifest.Drama.AspectRatio, 10, budget)
		creation, err := s.prepareVideoRemakeDraft(work, settings, chapters, budget)
		if err != nil {
			return work, err
		}
		work.ProjectID = creation.project.ID
		casts := videoRemakePackageCast(work, manifest.Cast, now)
		err = s.repo.Transaction(func(tx *repository.Repository) error {
			if err := tx.CreateDramaProject(&creation.project, creation.chapters, &creation.production, creation.episodes...); err != nil {
				return err
			}
			if err := tx.CreateDramaCasts(casts); err != nil {
				return err
			}
			return tx.CreateVideoRemake(&work)
		})
		if errors.Is(err, repository.ErrProjectNameConflict) {
			return work, dramaNameConflict()
		}
		return work, err
	})
}

func videoRemakePackageChapters(manifest dramaAssetManifest) ([]DramaChapterInput, error) {
	episodes := slices.Clone(manifest.Episodes)
	slices.SortStableFunc(episodes, func(a, b dramaAssetEpisode) int { return cmp.Compare(a.Number, b.Number) })
	chapters := make([]DramaChapterInput, 0, len(episodes))
	previous := 0
	for _, episode := range episodes {
		if episode.Number <= previous || len(episode.Shots) < 1 || len(episode.Shots) > production.MaxScriptShots {
			return nil, BadAuthRequest("资产包的集号重复或分镜数量无效")
		}
		previous = episode.Number
		segments := make(map[int]dramaAssetSegment, len(episode.Segments))
		for _, segment := range episode.Segments {
			segments[segment.Index] = segment
		}
		rows := slices.Clone(episode.Shots)
		slices.SortStableFunc(rows, func(a, b dramaAssetShot) int { return cmp.Compare(a.Position, b.Position) })
		shots := make([]production.ScriptShot, 0, len(rows))
		for index, row := range rows {
			segment := segments[row.SegmentIndex]
			videoPrompt := row.VideoPrompt
			if index == 0 || rows[index-1].SegmentIndex != row.SegmentIndex {
				videoPrompt = firstNonEmpty(segment.VideoPrompt, row.VideoPrompt)
			}
			shots = append(shots, production.ScriptShot{SourceNumber: itoa(index + 1), SourceSegment: truncateRunes(fmt.Sprintf("第 %d 段 %s", row.SegmentIndex+1, segment.Title), 240),
				Scene: row.Scene, Speaker: row.Speaker, Dialogue: row.Dialogue, Action: row.Action, Camera: row.Camera, ShotSize: row.ShotSize,
				DurationSeconds: float64(row.DurationMs) / 1000, ImagePrompt: row.ImagePrompt, VideoPrompt: videoPrompt})
		}
		encoded, err := json.Marshal(map[string]any{"shots": shots})
		if err != nil {
			return nil, err
		}
		if _, err := production.ParsePassthroughStoryboard(string(encoded)); err != nil {
			return nil, BadAuthRequest(fmt.Sprintf("资产包第 %d 集分镜有误：%s", episode.Number, err.Error()))
		}
		title := fmt.Sprintf("第 %d 集", episode.Number)
		if strings.TrimSpace(episode.Title) != "" {
			title += " · " + episode.Title
		}
		chapters = append(chapters, DramaChapterInput{Title: truncateRunes(title, 60), Text: string(encoded)})
	}
	return chapters, nil
}

func videoRemakePackageCast(work model.VideoRemakeWork, items []dramaAssetCast, now time.Time) []model.DramaCast {
	rows := make([]model.DramaCast, 0, len(items))
	parents := map[string]string{}
	seen := map[string]bool{}
	for _, looks := range []bool{false, true} {
		for _, item := range items {
			name, look := truncateRunes(strings.TrimSpace(item.Name), 60), truncateRunes(strings.TrimSpace(item.LookName), 60)
			if (look != "") != looks || name == "" || !validDramaCastKind(item.Kind) {
				continue
			}
			key := item.Kind + "\x00" + name
			parent := parents[key]
			if seen[key+"\x00"+look] || (looks && parent == "") {
				continue
			}
			seen[key+"\x00"+look] = true
			id := newID()
			if !looks {
				parents[key], parent = id, ""
			}
			aliases := make([]string, 0, min(len(item.Aliases), 30))
			for _, alias := range item.Aliases[:min(len(item.Aliases), 30)] {
				aliases = append(aliases, truncateRunes(strings.TrimSpace(alias), 60))
			}
			rows = append(rows, model.DramaCast{ID: id, ProjectID: work.ID, Kind: item.Kind, Name: name, ParentID: parent, LookName: look,
				Category: truncateRunes(item.Category, 32), Role: truncateRunes(item.Role, 120), AliasesJSON: encodeStringList(aliases),
				Description: truncateRunes(item.Description, 1000), Appearance: truncateRunes(item.Appearance, 1000),
				ImagePrompt: truncateRunes(item.ImagePrompt, 4000), VoiceInstructions: truncateRunes(item.VoiceInstructions, 500),
				ImageStatus: model.DramaMediaDraft, Revision: 1, Position: len(rows), CreatedAt: now, UpdatedAt: now})
		}
	}
	return rows
}
