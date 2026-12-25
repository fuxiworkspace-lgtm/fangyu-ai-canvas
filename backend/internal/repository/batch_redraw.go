package repository

import (
	"errors"

	"yingce/backend/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *Repository) BatchRedrawQueue(userID string) (model.BatchRedrawQueue, error) {
	row := model.BatchRedrawQueue{UserID: userID}
	err := r.db.First(&row, "user_id = ?", userID).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = nil
	}
	return row, err
}

func (r *Repository) SetBatchRedrawPaused(userID string, paused bool) error {
	return r.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&model.BatchRedrawQueue{UserID: userID, Paused: paused}).Error
}

func (r *Repository) BatchRedrawJobs(userID string, limit, offset int, statuses ...string) ([]model.BatchRedrawJob, error) {
	rows := []model.BatchRedrawJob{}
	q := r.db.Where("user_id = ? AND remake_id = ''", userID)
	if len(statuses) > 0 {
		q = q.Where("status IN ?", statuses)
	}
	if limit > 0 {
		q = q.Limit(limit).Offset(offset)
	}
	err := q.Order("created_at DESC, id DESC").Find(&rows).Error
	return rows, err
}

func (r *Repository) BatchRedrawCounts(userID string) (map[string]int64, error) {
	var rows []struct {
		Status string
		Count  int64
	}
	err := r.db.Model(&model.BatchRedrawJob{}).Where("user_id = ? AND remake_id = ''", userID).Select("status, count(*) AS count").Group("status").Scan(&rows).Error
	counts := make(map[string]int64, len(rows))
	for _, row := range rows {
		counts[row.Status] = row.Count
	}
	return counts, err
}

func (r *Repository) BatchRedrawLibrary(userID string, limit, offset int) ([]model.BatchRedrawJob, int64, error) {
	rows := []model.BatchRedrawJob{}
	var count int64
	q := r.db.Model(&model.BatchRedrawJob{}).Where("user_id = ? AND remake_id = '' AND project_id <> ''", userID)
	if err := q.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	err := q.Order("series ASC, created_at DESC, id DESC").Limit(limit).Offset(offset).Find(&rows).Error
	return rows, count, err
}

func (r *Repository) HasBatchRedrawSubmission(userID, submissionID string) (bool, error) {
	var count int64
	err := r.db.Model(&model.BatchRedrawJob{}).Where("user_id = ? AND remake_id = '' AND submission_id = ?", userID, submissionID).Limit(1).Count(&count).Error
	return count > 0, err
}

func (r *Repository) CreateBatchRedrawJobs(rows []model.BatchRedrawJob) error {
	return r.db.Create(&rows).Error
}

func (r *Repository) BatchRedrawUsers() ([]string, error) {
	var users []string
	paused := r.db.Model(&model.BatchRedrawQueue{}).Select("user_id").Where("paused = ?", true)
	err := r.db.Model(&model.BatchRedrawJob{}).Where("remake_id = '' AND status IN ? AND user_id NOT IN (?)", []string{model.BatchRedrawQueued, model.BatchRedrawRunning, model.BatchRedrawReview}, paused).
		Group("user_id").Pluck("user_id", &users).Error
	return users, err
}

func (r *Repository) NextBatchRedrawJob(userID string) (model.BatchRedrawJob, error) {
	var row model.BatchRedrawJob
	err := r.db.Where("user_id = ? AND remake_id = '' AND status IN ?", userID, []string{model.BatchRedrawRunning, model.BatchRedrawReview, model.BatchRedrawQueued}).
		Order(clause.OrderBy{Expression: clause.Expr{SQL: "CASE WHEN status = ? THEN 1 ELSE 0 END, created_at, id", Vars: []any{model.BatchRedrawQueued}}}).First(&row).Error
	return row, err
}

func (r *Repository) UpdateBatchRedrawJob(row model.BatchRedrawJob, fields map[string]any) error {
	return r.db.Model(&model.BatchRedrawJob{}).Where("user_id = ? AND id = ?", row.UserID, row.ID).Updates(fields).Error
}
