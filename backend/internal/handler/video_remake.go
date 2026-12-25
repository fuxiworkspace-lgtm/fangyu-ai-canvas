package handler

import (
	"github.com/gin-gonic/gin"

	"yingce/backend/internal/service"
)

func registerVideoRemakeRoutes(r *gin.RouterGroup, svc *service.Service) {
	work := r.Group("/video-remake", RequireFeature(svc, service.FeatureVideoWorkbench))
	work.GET("/works", dramaRoute(svc, 0, func(c *gin.Context, userID string) (any, error) {
		page, err := parsePositiveQueryInt(c.Query("page"), 1)
		if err != nil || page > 10000 {
			return nil, service.BadAuthRequest("页码无效")
		}
		return svc.VideoRemakeList(userID, page)
	}))
	work.GET("/models", dramaRoute(svc, 0, func(_ *gin.Context, userID string) (any, error) {
		catalog, err := svc.BatchRedrawOptions(userID)
		return gin.H{"models": catalog.Options["text"]}, err
	}))
	work.POST("/works", dramaRoute(svc, 64<<10, func(c *gin.Context, userID string) (any, error) {
		var req service.CreateVideoRemakeRequest
		if err := bindDramaJSON(c, &req); err != nil {
			return nil, err
		}
		return svc.CreateVideoRemake(c.Request.Context(), userID, req)
	}))
	work.POST("/import", dramaRoute(svc, 24<<20, func(c *gin.Context, userID string) (any, error) {
		var req service.ImportVideoRemakeRequest
		if err := bindDramaJSON(c, &req); err != nil {
			return nil, err
		}
		return svc.ImportVideoRemake(c.Request.Context(), userID, req)
	}))
	work.GET("/works/:id", dramaRoute(svc, 0, func(c *gin.Context, userID string) (any, error) {
		return svc.VideoRemakeDetail(userID, c.Param("id"))
	}))
	work.POST("/works/:id/cuts", dramaRoute(svc, 4<<10, func(c *gin.Context, userID string) (any, error) {
		var req struct {
			Starts []int `json:"starts"`
		}
		if err := bindDramaJSON(c, &req); err != nil {
			return nil, err
		}
		if req.Starts == nil {
			return nil, service.BadAuthRequest("请提交已确认的切分点")
		}
		if err := svc.ConfirmVideoRemakeCuts(c.Request.Context(), userID, c.Param("id"), req.Starts); err != nil {
			return nil, err
		}
		return svc.VideoRemakeDetail(userID, c.Param("id"))
	}))
	work.POST("/works/:id/retry", dramaRoute(svc, 0, func(c *gin.Context, userID string) (any, error) {
		if err := svc.RetryVideoRemake(c.Request.Context(), userID, c.Param("id")); err != nil {
			return nil, err
		}
		return svc.VideoRemakeDetail(userID, c.Param("id"))
	}))
}
