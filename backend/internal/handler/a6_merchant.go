package handler

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"yingce/backend/internal/model"
	"yingce/backend/internal/service"
)

func registerA6MerchantRoutes(r *gin.RouterGroup, svc *service.Service) {
	const site = "/admin/channel-websites/:id/merchant-catalog"
	config := func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var endpoint *string
		if c.Request.Method == http.MethodPut {
			var req struct {
				Endpoint *string `json:"endpoint" binding:"required"`
			}
			if c.ShouldBindJSON(&req) != nil {
				fail(c, 400, errors.New("请提供挂牌接口地址"))
				return
			}
			endpoint = req.Endpoint
		}
		value, err := svc.MerchantSiteConfig(user, c.Param("id"), endpoint)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"endpoint": value})
	}
	r.GET(site, config)
	r.PUT(site, config)
	r.GET(site+"/test", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.TestMerchantSite(c.Request.Context(), user, c.Param("id"), c.Query("upstream"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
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
			ListingID *int64 `json:"listingId"`
			ChannelID *int64 `json:"supplierChannelId"`
			Kind      string `json:"kind"`
			Name      string `json:"merchantName"`
			SourceURL string `json:"sourceUrl"`
			Reference string `json:"reference"`
			Page      int    `json:"page"`
		}
		if c.ShouldBindJSON(&req) != nil {
			fail(c, http.StatusBadRequest, errors.New("请提供型号、挂牌和商家渠道编号"))
			return
		}
		var mark *model.A6MerchantListing
		switch {
		case req.Kind == "manual":
			mark, err = svc.SetManualMerchant(user, c.Param("id"), c.Param("modelId"), req.Upstream, req.Name, req.SourceURL)
		case req.Kind == "catalog" && req.Reference != "":
			mark, err = svc.SetMerchantReference(c.Request.Context(), user, c.Param("id"), c.Param("modelId"), req.Upstream, req.Reference, req.Page)
		case req.Kind == "" && req.ListingID != nil && req.ChannelID != nil:
			mark, err = svc.SetAdminA6Mark(c.Request.Context(), user, c.Param("id"), c.Param("modelId"), req.Upstream, *req.ListingID, *req.ChannelID)
		default:
			fail(c, 400, errors.New("请提供商家来源，或选择有效挂牌"))
			return
		}
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"mark": mark})
	})
}
