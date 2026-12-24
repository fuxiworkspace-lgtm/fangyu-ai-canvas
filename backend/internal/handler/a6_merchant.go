package handler

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"yingce/backend/internal/service"
)

func registerA6MerchantRoutes(r *gin.RouterGroup, svc *service.Service) {
	const base = "/admin/channels/:id/models/:modelId"
	r.GET(base+"/merchant-listings", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
		if err != nil {
			fail(c, 400, errors.New("页码无效"))
			return
		}
		result, err := svc.AdminA6Listings(c.Request.Context(), user, c.Param("id"), c.Param("modelId"), c.Query("upstream"), page)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	r.PUT(base+"/merchant-mark", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req struct {
			Upstream  string `json:"upstream" binding:"required"`
			ListingID *int64 `json:"listingId" binding:"required"`
			ChannelID *int64 `json:"supplierChannelId" binding:"required"`
		}
		if c.ShouldBindJSON(&req) != nil {
			fail(c, http.StatusBadRequest, errors.New("请提供型号、挂牌和商家渠道编号"))
			return
		}
		mark, err := svc.SetAdminA6Mark(c.Request.Context(), user, c.Param("id"), c.Param("modelId"), req.Upstream, *req.ListingID, *req.ChannelID)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"mark": mark})
	})
}
