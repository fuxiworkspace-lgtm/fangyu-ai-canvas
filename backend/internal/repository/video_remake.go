package repository

import "yingce/backend/internal/model"

func (r *Repository) VideoRemakeWorks(userID string, page int) ([]model.VideoRemakeWork, int64, error) {
	rows := []model.VideoRemakeWork{}
	var total int64
	q := r.db.Model(&model.VideoRemakeWork{}).Where("user_id = ?", userID)
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := q.Order("updated_at DESC, id DESC").Offset((page - 1) * 24).Limit(24).Find(&rows).Error
	return rows, total, err
}

func (r *Repository) VideoRemakeWork(userID, id string) (model.VideoRemakeWork, error) {
	var row model.VideoRemakeWork
	err := r.db.Where("user_id = ? AND id = ?", userID, id).Take(&row).Error
	return row, err
}

func (r *Repository) VideoRemakeSubmission(userID, submissionID string) (model.VideoRemakeWork, error) {
	var row model.VideoRemakeWork
	err := r.db.Where("user_id = ? AND submission_id = ?", userID, submissionID).Take(&row).Error
	return row, err
}

func (r *Repository) CreateVideoRemake(row *model.VideoRemakeWork) error {
	return r.db.Create(row).Error
}

func (r *Repository) UpdateVideoRemake(row model.VideoRemakeWork, fields map[string]any) error {
	return r.db.Model(&model.VideoRemakeWork{}).Where("user_id = ? AND id = ?", row.UserID, row.ID).Updates(fields).Error
}

func (r *Repository) PendingVideoRemakes() ([]model.VideoRemakeWork, error) {
	var rows []model.VideoRemakeWork
	err := r.db.Where("status = ?", model.VideoRemakeAnalyzing).Order("created_at, id").Find(&rows).Error
	return rows, err
}

func (r *Repository) VideoRemakeSources(userID, id string) ([]model.BatchRedrawJob, error) {
	rows := []model.BatchRedrawJob{}
	err := r.db.Where("user_id = ? AND remake_id = ?", userID, id).Order("created_at, id").Find(&rows).Error
	return rows, err
}
