package app

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"yingce/backend/internal/model"
)

const a6MarketURL = "https://a6api.cc/api/marketplace/public/channels/search"

type a6MerchantMark struct {
	Base    string                  `json:"base,omitempty"`
	ModelID string                  `json:"modelId"`
	Listing model.A6MerchantListing `json:"listing"`
}

type A6MerchantPage struct {
	Unsupported bool                      `json:"unsupported,omitempty"`
	Items       []model.A6MerchantListing `json:"items"`
	Total       int                       `json:"total"`
	Stale       bool                      `json:"stale"`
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
	if len(items) == 0 {
		return nil
	}
	byID := make(map[string]*model.ChannelModel, len(items))
	for i := range items {
		items[i].A6Market = a6MarketChannel(channel.BaseURL)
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
		if (mark.Base == "" && !a6MarketChannel(channel.BaseURL)) || (mark.Base != "" && mark.Base != merchantBaseID(channel.BaseURL)) {
			continue
		}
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

func (s *Service) merchantModelChannel(actor *model.User, channelID, modelID, upstream string) (*model.ModelChannel, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	channel, err := s.repo.AdminSystemChannel(channelID)
	if err != nil {
		return nil, err
	}
	item, err := s.repo.ChannelModelByID(channelID, modelID)
	if err != nil {
		return nil, err
	}
	if !a6HasModel(item, upstream) {
		return nil, BadAuthRequest("上游型号已变化，请刷新模型列表")
	}
	return channel, nil
}

var a6PublicClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (s *Service) AdminA6Listings(ctx context.Context, actor *model.User, channelID, modelID, upstream string, page int) (*A6MerchantPage, error) {
	channel, err := s.merchantModelChannel(actor, channelID, modelID, upstream)
	if err != nil {
		return nil, err
	}
	return s.publicMerchantListings(ctx, channel.WebsiteID, channel.BaseURL, upstream, page, 0)
}

func (s *Service) persistMerchant(actor *model.User, channel *model.ModelChannel, modelID string, listing model.A6MerchantListing) (*model.A6MerchantListing, error) {
	body, err := json.Marshal(a6MerchantMark{Base: merchantBaseID(channel.BaseURL), ModelID: modelID, Listing: listing})
	if err != nil {
		return nil, err
	}
	err = s.repo.SaveSystemSetting(&model.SystemSetting{Key: a6MarkKey(channel.ID, modelID, listing.ModelName), ValueJSON: string(body), UpdatedBy: actor.ID})
	return &listing, err
}

func (s *Service) SetAdminA6Mark(ctx context.Context, actor *model.User, channelID, modelID, upstream string, listingID, supplierChannelID int64) (*model.A6MerchantListing, error) {
	channel, err := s.merchantModelChannel(actor, channelID, modelID, upstream)
	if err != nil {
		return nil, err
	}
	if listingID == 0 && supplierChannelID == 0 {
		return nil, s.repo.DeleteSystemSetting(a6MarkKey(channelID, modelID, upstream))
	}
	if listingID <= 0 || supplierChannelID <= 0 {
		return nil, BadAuthRequest("请选择有效商家挂牌")
	}
	page, err := s.publicMerchantListings(ctx, channel.WebsiteID, channel.BaseURL, upstream, 1, supplierChannelID)
	if err != nil {
		return nil, err
	}
	for _, listing := range page.Items {
		if listing.ListingID == listingID && listing.ChannelID == supplierChannelID {
			return s.persistMerchant(actor, channel, modelID, listing)
		}
	}
	return nil, BadAuthRequest("这条挂牌已变化，请重新查询商家")
}

func (s *Service) SetMerchantReference(ctx context.Context, actor *model.User, channelID, modelID, upstream, ref string, page int) (*model.A6MerchantListing, error) {
	channel, err := s.merchantModelChannel(actor, channelID, modelID, upstream)
	if err != nil {
		return nil, err
	}
	listings, err := s.publicMerchantListings(ctx, channel.WebsiteID, channel.BaseURL, upstream, page, 0)
	if err != nil {
		return nil, err
	}
	for _, listing := range listings.Items {
		if ref != "" && listing.Reference == ref {
			return s.persistMerchant(actor, channel, modelID, listing)
		}
	}
	return nil, BadAuthRequest("这条挂牌已变化，请重新查询商家")
}

func (s *Service) SetManualMerchant(actor *model.User, channelID, modelID, upstream, name, link string) (*model.A6MerchantListing, error) {
	channel, err := s.merchantModelChannel(actor, channelID, modelID, upstream)
	if err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	link = merchantLink(strings.TrimSpace(link))
	if name == "" || len([]rune(name)) > 120 || link == "" {
		return nil, BadAuthRequest("请填写商家名称（最多 120 字）和完整的 HTTP 或 HTTPS 来源链接")
	}
	return s.persistMerchant(actor, channel, modelID, model.A6MerchantListing{Kind: "manual", ModelName: upstream, SupplierName: name, SourceURL: link})
}
