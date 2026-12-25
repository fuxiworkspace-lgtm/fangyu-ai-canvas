package handler

import (
	"github.com/gin-gonic/gin"

	"yingce/backend/internal/service"
)

func registerBatchRedrawRoutes(r *gin.RouterGroup, svc *service.Service) {
	batch := r.Group("/batch-redraw")
	batch.GET("/models", dramaRoute(svc, 0, func(_ *gin.Context, userID string) (any, error) {
		return svc.BatchRedrawOptions(userID)
	}))
	batch.GET("/jobs", dramaRoute(svc, 0, func(c *gin.Context, userID string) (any, error) {
		page, err := parsePositiveQueryInt(c.Query("page"), 1)
		if err != nil || page > 10000 {
			return nil, service.BadAuthRequest("页码无效")
		}
		return svc.BatchRedraw(userID, page, c.Query("filter"))
	}))
	batch.POST("/jobs", dramaRoute(svc, 64<<10, func(c *gin.Context, userID string) (any, error) {
		var req service.CreateBatchRedrawRequest
		if err := bindDramaJSON(c, &req); err != nil {
			return nil, err
		}
		if err := svc.CreateBatchRedraw(c.Request.Context(), userID, req); err != nil {
			return nil, err
		}
		return svc.BatchRedraw(userID, 1, "")
	}))
	for _, action := range []string{"pause", "resume", "retry-failed", "recover"} {
		batch.POST("/queue/"+action, dramaRoute(svc, 0, func(c *gin.Context, userID string) (any, error) {
			if err := svc.ControlBatchRedraw(c.Request.Context(), userID, action); err != nil {
				return nil, err
			}
			return svc.BatchRedraw(userID, 1, "")
		}))
	}
}
