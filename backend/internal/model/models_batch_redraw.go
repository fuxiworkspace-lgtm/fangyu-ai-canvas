package model

import "time"

const (
	BatchRedrawQueued   = "queued"
	BatchRedrawRunning  = "running"
	BatchRedrawReview   = "review"
	BatchRedrawComplete = "completed"
	BatchRedrawFailed   = "failed"
)

type BatchRedrawQueue struct {
	UserID string `gorm:"primaryKey;size:36"`
	Paused bool   `gorm:"not null"`
}

type BatchRedrawJob struct {
	ID              string    `json:"id" gorm:"primaryKey;size:36"`
	UserID          string    `json:"-" gorm:"size:36;uniqueIndex:idx_batch_redraw_submission,priority:1;index:idx_batch_redraw_status,priority:1"`
	SubmissionID    string    `json:"-" gorm:"size:64;uniqueIndex:idx_batch_redraw_submission,priority:2"`
	SourceID        string    `json:"sourceId" gorm:"size:36;uniqueIndex:idx_batch_redraw_submission,priority:3"`
	Title           string    `json:"title" gorm:"size:200"`
	Series          string    `json:"series" gorm:"size:80"`
	Status          string    `json:"status" gorm:"size:24;index;index:idx_batch_redraw_status,priority:2"`
	Stage           string    `json:"stage" gorm:"size:24"`
	Error           string    `json:"error,omitempty" gorm:"type:text"`
	SettingsJSON    string    `json:"-" gorm:"type:text"`
	ProjectID       string    `json:"projectId,omitempty" gorm:"size:36;index"`
	EpisodeID       string    `json:"episodeId,omitempty" gorm:"size:36"`
	AnalysisTaskID  string    `json:"-" gorm:"size:36"`
	AnalysisSpent   int64     `json:"-"`
	RemakeID        string    `json:"-" gorm:"size:36;not null;default:'';index"`
	StoryboardJSON  string    `json:"-" gorm:"type:text"`
	RenderTaskID    string    `json:"-" gorm:"size:36"`
	RenderRevision  int64     `json:"-"`
	FinalResourceID string    `json:"finalResourceId,omitempty" gorm:"size:36"`
	ExportDraft     bool      `json:"exportDraft"`
	RetryProduction bool      `json:"-"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}
