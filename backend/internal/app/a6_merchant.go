package app

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"yingce/backend/internal/model"
)

const a6MarketURL = "https://a6api.cc/api/marketplace/public/channels/search"

type a6MerchantMark struct {
	ModelID string                  `json:"modelId"`
	Listing model.A6MerchantListing `json:"listing"`
}

type A6MerchantPage struct {
	Items []model.A6MerchantListing `json:"items"`
	Total int                       `json:"total"`
	Stale bool                      `json:"stale"`
}

func a6MarketChannel(base string) bool {
	u, err := url.Parse(base)
	if err != nil || u.Scheme != "https" {
		return false
	}
	switch strings.ToLower(u.Hostname()) {
	case "a6api.cc", "www.a6api.cc", "api.a6api.cc":
		return true
	}
	return false
}

func a6HasModel(item *model.ChannelModel, key string) bool {
	if key == "" {
		return false
	}
	if firstNonEmpty(item.ProviderModelKey, item.ModelKey) == key {
		return true
	}
	for _, tier := range item.PriceTiers {
		if tier.ProviderModelKey == key {
			return true
		}
	}
	return false
}

func a6MarkPrefix(channelID string) string { return "a6mark:" + channelID + ":" }

func a6MarkKey(channelID, modelID, upstream string) string {
	digest := sha256.Sum256([]byte(modelID + "\x00" + upstream))
	return fmt.Sprintf("%s%x", a6MarkPrefix(channelID), digest[:16])
}

func (s *Service) attachA6Marks(channel *model.ModelChannel, items []model.ChannelModel) error {
	if !a6MarketChannel(channel.BaseURL) || len(items) == 0 {
		return nil
	}
	byID := make(map[string]*model.ChannelModel, len(items))
	for i := range items {
		items[i].A6Market = true
		byID[items[i].ID] = &items[i]
	}
	settings, err := s.repo.SystemSettingsWithPrefix(a6MarkPrefix(channel.ID), -1)
	if err != nil {
		return err
	}
	for _, setting := range settings {
		var mark a6MerchantMark
		if err := json.Unmarshal([]byte(setting.ValueJSON), &mark); err != nil {
			return err
		}
		item := byID[mark.ModelID]
		if item == nil || !a6HasModel(item, mark.Listing.ModelName) {
			continue
		}
		if item.A6Marks == nil {
			item.A6Marks = make(map[string]model.A6MerchantListing)
		}
		item.A6Marks[mark.Listing.ModelName] = mark.Listing
	}
	return nil
}

func (s *Service) checkA6MerchantModel(actor *model.User, channelID, modelID, upstream string) error {
	if err := s.RequireAdmin(actor); err != nil {
		return err
	}
	channel, err := s.repo.AdminSystemChannel(channelID)
	if err != nil {
		return err
	}
	if !a6MarketChannel(channel.BaseURL) {
		return BadAuthRequest("该渠道未使用 A6API")
	}
	item, err := s.repo.ChannelModelByID(channelID, modelID)
	if err != nil {
		return err
	}
	if !a6HasModel(item, upstream) {
		return BadAuthRequest("上游型号已变化，请刷新模型列表")
	}
	return nil
}

func fetchA6Listings(ctx context.Context, client *http.Client, endpoint, upstream string, page int, channelID int64) (*A6MerchantPage, error) {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	q := url.Values{"model": {upstream}, "page": {strconv.Itoa(page)}, "page_size": {"20"}}
	if channelID > 0 {
		q.Set("channel_id", strconv.FormatInt(channelID, 10))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, NewAppError(502, "暂时无法连接 A6API 模型广场，请重试")
	}
	defer resp.Body.Close()
	var payload struct {
		Success bool `json:"success"`
		Data    *struct {
			Items []struct {
				model.A6MerchantListing
				Availability int `json:"listing_availability"`
			} `json:"items"`
			Total int  `json:"total"`
			Stale bool `json:"stale"`
		} `json:"data"`
	}
	if resp.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&payload) != nil || !payload.Success || payload.Data == nil || payload.Data.Items == nil {
		return nil, NewAppError(502, "A6API 未返回有效的商家清单，请重试")
	}
	result := &A6MerchantPage{Items: []model.A6MerchantListing{}, Total: payload.Data.Total, Stale: payload.Data.Stale}
	for _, row := range payload.Data.Items {
		if row.ModelName == upstream && row.Availability == 1 && row.ListingID > 0 && row.SupplierID > 0 && row.ChannelID > 0 && (channelID == 0 || row.ChannelID == channelID) {
			result.Items = append(result.Items, row.A6MerchantListing)
		}
	}
	return result, nil
}

var a6PublicClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (s *Service) AdminA6Listings(ctx context.Context, actor *model.User, channelID, modelID, upstream string, page int) (*A6MerchantPage, error) {
	if err := s.checkA6MerchantModel(actor, channelID, modelID, upstream); err != nil {
		return nil, err
	}
	if page < 1 || page > 1000 {
		return nil, BadAuthRequest("页码无效")
	}
	return fetchA6Listings(ctx, a6PublicClient, a6MarketURL, upstream, page, 0)
}

func (s *Service) SetAdminA6Mark(ctx context.Context, actor *model.User, channelID, modelID, upstream string, listingID, supplierChannelID int64) (*model.A6MerchantListing, error) {
	if err := s.checkA6MerchantModel(actor, channelID, modelID, upstream); err != nil {
		return nil, err
	}
	key := a6MarkKey(channelID, modelID, upstream)
	if listingID == 0 && supplierChannelID == 0 {
		return nil, s.repo.DeleteSystemSetting(key)
	}
	if listingID <= 0 || supplierChannelID <= 0 {
		return nil, BadAuthRequest("请选择有效商家挂牌")
	}
	page, err := fetchA6Listings(ctx, a6PublicClient, a6MarketURL, upstream, 1, supplierChannelID)
	if err != nil {
		return nil, err
	}
	for _, listing := range page.Items {
		if listing.ListingID != listingID {
			continue
		}
		body, err := json.Marshal(a6MerchantMark{ModelID: modelID, Listing: listing})
		if err != nil {
			return nil, err
		}
		err = s.repo.SaveSystemSetting(&model.SystemSetting{Key: key, ValueJSON: string(body), UpdatedBy: actor.ID})
		return &listing, err
	}
	return nil, BadAuthRequest("这条挂牌已变化，请重新查询商家")
}
