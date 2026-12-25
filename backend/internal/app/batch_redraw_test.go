package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/mattn/go-sqlite3"

	"yingce/backend/internal/model"
)

func TestBatchRedrawQueuePauseAndRetry(t *testing.T) {
	svc, fake := newDramaTestService(t)
	if err := fake.db.AutoMigrate(&model.BatchRedrawQueue{}, &model.BatchRedrawJob{}); err != nil {
		t.Fatal(err)
	}
	project := createTestDrama(t, svc, DramaReviewAuto).Project.ID
	owner := "usr-drama"
	jobs := []model.BatchRedrawJob{
		{ID: "a", UserID: owner, SourceID: "a-src", Status: model.BatchRedrawRunning, Stage: "production", ProjectID: project, AnalysisTaskID: "paid-analysis"},
		{ID: "b", UserID: owner, SourceID: "b-src", Status: model.BatchRedrawFailed, Stage: "render", AnalysisTaskID: "paid-analysis-b", RenderTaskID: "failed-render"},
		{ID: "c", UserID: owner, SourceID: "c-src", Status: model.BatchRedrawComplete, Stage: "archive", FinalResourceID: "final"},
		{ID: "d", UserID: "outsider", SourceID: "d-src", Status: model.BatchRedrawFailed, Stage: "analysis"},
	}
	if err := svc.repo.CreateBatchRedrawJobs(jobs); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, action := range []string{"pause", "recover", "retry-failed"} {
		if err := svc.ControlBatchRedraw(ctx, owner, action); err != nil {
			t.Fatal(err)
		}
	}
	view, err := svc.BatchRedraw(owner, 1, "")
	if err != nil || !view.Paused || view.Counts[model.BatchRedrawQueued] != 1 || view.Counts[model.BatchRedrawComplete] != 1 {
		t.Fatalf("unexpected queue: %+v, %v", view, err)
	}
	for _, job := range view.Jobs {
		switch job.ID {
		case "b":
			if job.Stage != "render" || job.RenderTaskID != "" || job.AnalysisTaskID != "paid-analysis-b" {
				t.Fatalf("retry should keep paid work: %+v", job)
			}
		case "c":
			if job.FinalResourceID != "final" || job.Status != model.BatchRedrawComplete {
				t.Fatalf("completed job changed: %+v", job)
			}
		case "d":
			t.Fatal("another account's job was returned")
		}
	}
	production, err := svc.repo.DramaProduction(project)
	if err != nil || production.Status != model.DramaStatusPaused || production.PauseReason != batchRedrawQueuePause {
		t.Fatalf("linked project not paused: %+v, %v", production, err)
	}
	if err := svc.ControlBatchRedraw(ctx, owner, "resume"); err != nil {
		t.Fatal(err)
	}
	current, err := svc.repo.NextBatchRedrawJob(owner)
	if err != nil || current.ID != "a" || current.AnalysisTaskID != "paid-analysis" {
		t.Fatalf("resume skipped the in-flight job: %+v, %v", current, err)
	}
	archive, err := svc.BatchRedraw(owner, 1, "archive")
	if err != nil || len(archive.Jobs) != 1 || archive.Jobs[0].ID != "c" {
		t.Fatalf("unexpected archive: %+v, %v", archive, err)
	}
}

func TestBatchRedrawContentionKeepsDramaJobQueued(t *testing.T) {
	svc, _ := newDramaTestService(t)
	project := createTestDrama(t, svc, DramaReviewAuto).Project.ID
	svc.dramaTaskHook = func(string, CreateTaskRequest, *renderProject) (*model.Task, error) {
		return nil, sqlite3.Error{Code: sqlite3.ErrBusy}
	}
	row, err := svc.repo.DramaProduction(project)
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.tickDrama(row); err == nil {
		t.Fatal("expected database contention to defer dispatch")
	}
	jobs, err := svc.repo.DramaJobsByStatus(project, model.DramaJobQueued, model.DramaJobFailed)
	if err != nil || len(jobs) != 1 || jobs[0].Status != model.DramaJobQueued {
		t.Fatalf("contention changed job state: %+v, %v", jobs, err)
	}
}

func TestBatchRedrawQuoteUsesRemainingBudget(t *testing.T) {
	svc, fake := newDramaTestService(t)
	row := &model.DramaProduction{ProjectID: createTestDrama(t, svc, DramaReviewAuto).Project.ID, UserID: "usr-drama", BudgetMicrocredits: 100}
	seedDramaBillingOrder(t, fake.db, row.ProjectID, "reserved-batch-fixture", model.BillingOrder{Status: model.BillingStatusReserved, AmountMicrocredits: 90, CreatedAt: time.Now()})
	task := &model.Task{}
	if err := capDramaBatchOrder(svc.repo, row, task, &model.BillingOrder{AmountMicrocredits: 11}); !errors.Is(err, errDramaQuoteOverBudget) {
		t.Fatalf("quote exceeded remaining budget: %v", err)
	}
	order := &model.BillingOrder{AmountMicrocredits: 10}
	if err := capDramaBatchOrder(svc.repo, row, task, order); err != nil || !order.ChargeLimitSet || order.ChargeLimitMicrocredits != 10 || task.AuthorizedChargeMicrocredits != 10 {
		t.Fatalf("missing authorized limit: %+v, %v", order, err)
	}
}
