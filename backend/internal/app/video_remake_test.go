package app

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"yingce/backend/internal/model"
	"yingce/backend/internal/production"
)

func TestVideoRemakeWholeFilmCutConfirmation(t *testing.T) {
	svc, fake := newDramaTestService(t)
	if err := fake.db.AutoMigrate(&model.VideoRemakeWork{}, &model.BatchRedrawJob{}); err != nil {
		t.Fatal(err)
	}
	owner, ctx := "usr-drama", context.Background()
	work := model.VideoRemakeWork{ID: "whole-film-review", UserID: owner, Name: "整部拆镜", Origin: "video", EpisodeCount: 1, Status: model.VideoRemakeAnalyzing}
	if err := svc.repo.CreateVideoRemake(&work); err != nil {
		t.Fatal(err)
	}
	settings := videoRemakeSettings("9:16", 10, 30_000_000)
	settings.RemakeLayout, settings.RemakeGenre = "whole", "电影"
	encoded, _ := json.Marshal(settings)
	job := model.BatchRedrawJob{ID: "whole-film-source", RemakeID: work.ID, UserID: owner, SourceID: "original", SettingsJSON: string(encoded), Status: model.BatchRedrawRunning}
	if err := svc.repo.CreateBatchRedrawJobs([]model.BatchRedrawJob{job}); err != nil {
		t.Fatal(err)
	}
	shots := []production.ScriptShot{{Action: "拾起钥匙", Scene: "门口", DurationSeconds: 2}, {Action: "打开门", Scene: "门口", DurationSeconds: 1}, {Action: "进屋", Scene: "室内", DurationSeconds: 3}}
	if err := svc.recordVideoRemakeAnalysis(job, `{"episodeStarts":[4,3,3,1],"relationships":["两人是邻居"]}`, shots, 10, 1_000_000); err != nil {
		t.Fatal(err)
	}
	if err := svc.advanceVideoRemake(work); err != nil {
		t.Fatal(err)
	}
	detail, err := svc.VideoRemakeDetail(owner, work.ID)
	if err != nil || detail.Work.Status != model.VideoRemakeReviewCuts || detail.Work.ProjectID != "" || detail.Genre != "电影" {
		t.Fatalf("expected cut review: %+v, %v", detail, err)
	}
	var board remakeStoryboard
	if err := json.Unmarshal(detail.Sources[0].Storyboard, &board); err != nil || !slices.Equal(board.EpisodeStarts, []int{3}) {
		t.Fatalf("invalid suggestions: %+v, %v", board, err)
	}
	if err := svc.ConfirmVideoRemakeCuts(ctx, "other", work.ID, []int{2}); err == nil {
		t.Fatal("accepted another owner's edit")
	}
	for _, invalid := range [][]int{{1}, {4}, {2, 2}, {3, 2}} {
		if err := svc.ConfirmVideoRemakeCuts(ctx, owner, work.ID, invalid); err == nil {
			t.Fatalf("accepted invalid cuts %v", invalid)
		}
	}
	if err := svc.ConfirmVideoRemakeCuts(ctx, owner, work.ID, []int{2}); err != nil {
		t.Fatal(err)
	}
	ready, err := svc.VideoRemakeDetail(owner, work.ID)
	if err != nil || ready.Work.Status != model.VideoRemakeReady || ready.Work.EpisodeCount != 2 || ready.Work.ProjectID == "" {
		t.Fatalf("missing split project: %+v, %v", ready, err)
	}
	draft, err := svc.DramaDraft(owner, ready.Work.ProjectID)
	if err != nil {
		t.Fatal(err)
	}
	var form struct {
		Chapters []DramaChapterInput `json:"storyboardSheets"`
	}
	if err := json.Unmarshal([]byte(draft.Form.SourceText), &form); err != nil || len(form.Chapters) != 2 || strings.Contains(form.Chapters[0].Text, "打开门") || !strings.Contains(form.Chapters[1].Text, "打开门") {
		t.Fatalf("incorrect boundary: %+v", form)
	}
	if err := svc.ConfirmVideoRemakeCuts(ctx, owner, work.ID, []int{2}); err != nil {
		t.Fatal(err)
	}
	again, err := svc.repo.VideoRemakeWork(owner, work.ID)
	if err != nil || again.ProjectID != ready.Work.ProjectID {
		t.Fatal("repeat confirmation created another draft")
	}
}

func TestVideoRemakeImportPreservesDraftAndOwnership(t *testing.T) {
	svc, fake := newDramaTestService(t)
	if err := fake.db.AutoMigrate(&model.VideoRemakeWork{}, &model.BatchRedrawJob{}); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	request := ImportVideoRemakeRequest{SubmissionID: "video-remake-import-fixture", Name: "素材复核", Manifest: dramaAssetManifest{
		Format: DramaAssetPackageFormat, Version: dramaAssetPackageVersion, Drama: dramaAssetDrama{Name: "素材", AspectRatio: "16:9"},
		Cast: []dramaAssetCast{{Kind: "character", Name: "画师", Description: "新生"}, {Kind: "character", Name: "画师", LookName: "上课"}},
		Episodes: []dramaAssetEpisode{
			{Number: 6, Title: "到达", Shots: []dramaAssetShot{{Position: 0, DurationMs: 3500, Action: "走进教室", Scene: "教室"}}},
			{Number: 3, Title: "出发", Shots: []dramaAssetShot{{Position: 0, DurationMs: 2500, Action: "合上画具箱", Speaker: "画师", Dialogue: "出发吧。"}}},
		},
	}}
	work, err := svc.ImportVideoRemake(ctx, "usr-drama", request)
	if err != nil {
		t.Fatal(err)
	}
	again, err := svc.ImportVideoRemake(ctx, "usr-drama", request)
	if err != nil || again.ID != work.ID {
		t.Fatalf("restore not idempotent: %+v, %v", again, err)
	}
	draft, err := svc.DramaDraft("usr-drama", work.ProjectID)
	if err != nil {
		t.Fatal(err)
	}
	var form struct {
		StoryboardSheets []DramaChapterInput `json:"storyboardSheets"`
	}
	if err := json.Unmarshal([]byte(draft.Form.SourceText), &form); err != nil {
		t.Fatal(err)
	}
	if len(form.StoryboardSheets) != 2 || !strings.Contains(form.StoryboardSheets[0].Text, "出发吧。") || !draft.Settings.Passthrough || !draft.Settings.StrictBudget {
		t.Fatalf("incorrect import: %+v, %+v", draft, form)
	}
	casts, err := svc.repo.DramaCasts(work.ProjectID)
	if err != nil || len(casts) != 2 || casts[1].ParentID != casts[0].ID {
		t.Fatalf("imported role and look not connected: %+v, %v", casts, err)
	}
	if _, err := svc.VideoRemakeDetail("unrelated", work.ID); err == nil {
		t.Fatal("foreign work was readable")
	}
	request.SubmissionID += "-broken"
	request.Manifest.Episodes[0].Shots[0].DurationMs = 0
	if _, err := svc.ImportVideoRemake(ctx, "usr-drama", request); err == nil {
		t.Fatal("accepted invalid shot duration")
	}
	_, total, err := svc.repo.VideoRemakeWorks("usr-drama", 1)
	if err != nil || total != 1 {
		t.Fatalf("invalid import left a work: total %d, %v", total, err)
	}
}
