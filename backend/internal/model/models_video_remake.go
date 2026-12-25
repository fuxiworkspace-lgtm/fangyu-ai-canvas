package model

import "time"

const (
	VideoRemakeAnalyzing  = "analyzing"
	VideoRemakeReviewCuts = "review_cuts"
	VideoRemakeReady      = "ready"
	VideoRemakeFailed     = "failed"
)

type VideoRemakeWork struct {
	ID           string    `json:"id" gorm:"primaryKey;size:36"`
	UserID       string    `json:"-" gorm:"size:36;uniqueIndex:idx_video_remake_submission,priority:1;index:idx_video_remake_owner_time,priority:1"`
	SubmissionID string    `json:"-" gorm:"size:64;uniqueIndex:idx_video_remake_submission,priority:2"`
	Name         string    `json:"name" gorm:"size:80"`
	Status       string    `json:"status" gorm:"size:24;index"`
	Error        string    `json:"error,omitempty" gorm:"type:text"`
	Origin       string    `json:"origin" gorm:"size:16"`
	ModelLabel   string    `json:"modelLabel,omitempty" gorm:"size:200"`
	EpisodeCount int       `json:"episodeCount"`
	ProjectID    string    `json:"projectId,omitempty" gorm:"size:36;index"`
	CreatedAt    time.Time `json:"createdAt"`
	UpdatedAt    time.Time `json:"updatedAt" gorm:"index:idx_video_remake_owner_time,priority:2"`
}
