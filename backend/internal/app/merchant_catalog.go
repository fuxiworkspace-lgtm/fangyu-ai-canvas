package app

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"yingce/backend/internal/model"
	"yingce/backend/internal/outbound"
)

const merchantCatalogPath = "/api/marketplace/public/channels/search"

var merchantPublicClient = outbound.CustomRelayHTTPClient(10 * time.Second)

func merchantLink(raw string) string {
	if len(raw) > 2048 || strings.ContainsAny(raw, "\\\r\n\t ") {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	return u.String()
}

func merchantEndpoint(base, custom string) (string, error) {
	if custom == "" && a6MarketChannel(base) {
		return a6MarketURL, nil
	}
	if custom == "" {
		custom = merchantCatalogPath
	}
	if strings.HasPrefix(custom, "/") && !strings.HasPrefix(custom, "//") {
		u, err := url.Parse(base)
		if err != nil || u.User != nil {
			return "", BadAuthRequest("网站地址无效")
		}
		custom = u.Scheme + "://" + u.Host + custom
	}
	u, err := url.Parse(merchantLink(custom))
	if err != nil || u.Scheme != "https" || u.RawQuery != "" || u.Fragment != "" || u.ForceQuery {
		return "", BadAuthRequest("挂牌接口请填写 HTTPS 地址或以 / 开头的路径，不含查询参数和片段")
	}
	return u.String(), nil
}

func merchantConfigKey(siteID, base string) string {
	return "merchant-catalog:" + siteID + ":" + merchantBaseID(base)
}

func merchantBaseID(base string) string {
	digest := sha256.Sum256([]byte(model.CanonicalWebsiteURL(base)))
	return fmt.Sprintf("%x", digest[:12])
}

func (s *Service) merchantConfig(siteID, base string) (string, error) {
	if siteID == "" {
		return "", nil
	}
	row, err := s.repo.SystemSettingOptional(merchantConfigKey(siteID, base))
	if err != nil || row == nil {
		return "", err
	}
	var custom string
	err = json.Unmarshal([]byte(row.ValueJSON), &custom)
	return custom, err
}

func (s *Service) MerchantSiteConfig(actor *model.User, siteID string, update *string) (string, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return "", err
	}
	site, err := s.repo.ChannelWebsite(siteID)
	if err != nil {
		return "", err
	}
	if update == nil {
		return s.merchantConfig(site.ID, site.BaseURL)
	}
	custom := strings.TrimSpace(*update)
	key := merchantConfigKey(site.ID, site.BaseURL)
	if custom == "" {
		return "", s.repo.DeleteSystemSetting(key)
	}
	if _, err := merchantEndpoint(site.BaseURL, custom); err != nil {
		return "", err
	}
	body, _ := json.Marshal(custom)
	return custom, s.repo.SaveSystemSetting(&model.SystemSetting{Key: key, ValueJSON: string(body), UpdatedBy: actor.ID})
}

func (s *Service) TestMerchantSite(ctx context.Context, actor *model.User, siteID, upstream string) (*A6MerchantPage, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	site, err := s.repo.ChannelWebsite(siteID)
	if err != nil {
		return nil, err
	}
	return s.publicMerchantListings(ctx, site.ID, site.BaseURL, strings.TrimSpace(upstream), 1, 0)
}

func (s *Service) publicMerchantListings(ctx context.Context, siteID, base, upstream string, page int, filterID int64) (*A6MerchantPage, error) {
	if page < 1 || page > 1000 || upstream == "" || len(upstream) > 512 {
		return nil, BadAuthRequest("请提供上游型号和有效页码")
	}
	custom, err := s.merchantConfig(siteID, base)
	if err != nil {
		return nil, err
	}
	endpoint, err := merchantEndpoint(base, custom)
	if err != nil && custom == "" {
		return &A6MerchantPage{Items: []model.A6MerchantListing{}, Unsupported: true}, nil
	}
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	result, err := readMerchantPage(ctx, endpoint, upstream, page, filterID)
	if err != nil || !result.Unsupported || custom != "" || a6MarketChannel(base) {
		return result, err
	}
	discovered := discoverMerchantEndpoint(ctx, base)
	if discovered == "" || discovered == endpoint {
		return result, nil
	}
	return readMerchantPage(ctx, discovered, upstream, page, filterID)
}

func readMerchantPage(ctx context.Context, endpoint, upstream string, page int, filterID int64) (*A6MerchantPage, error) {
	result := &A6MerchantPage{Items: []model.A6MerchantListing{}}
	client := merchantPublicClient
	if endpoint == a6MarketURL {
		client = a6PublicClient
	} else if _, err := outbound.ValidateCustomRelayURL(endpoint); err != nil {
		return nil, NewAppError(502, "无法解析或访问该公开挂牌地址，请检查地址或手动标记")
	}
	q := url.Values{"model": {upstream}, "page": {strconv.Itoa(page)}, "page_size": {"20"}}
	if filterID > 0 {
		q.Set("channel_id", strconv.FormatInt(filterID, 10))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return nil, NewAppError(502, "暂时无法访问公开挂牌接口，可重试或手动标记")
	}
	defer resp.Body.Close()
	mediaType, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if resp.StatusCode == 404 || resp.StatusCode == 405 || (resp.StatusCode == 200 && mediaType == "text/html") {
		result.Unsupported = true
		return result, nil
	}
	if resp.StatusCode != 200 {
		return nil, NewAppError(502, fmt.Sprintf("挂牌接口返回 HTTP %d，可手动标记", resp.StatusCode))
	}
	const limit = 4 << 20
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || len(body) > limit {
		return nil, NewAppError(502, "挂牌接口的响应读取失败或过大")
	}
	var data struct {
		Items []struct {
			ID       string `json:"id"`
			Model    string `json:"model"`
			Merchant string `json:"merchant"`
			URL      string `json:"url"`
		} `json:"items"`
		Total   int  `json:"total"`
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
	if json.Unmarshal(body, &data) != nil {
		return nil, NewAppError(502, "挂牌接口未返回可识别的 JSON，请检查接口或手动标记")
	}
	switch {
	case data.Success && data.Data != nil && data.Data.Items != nil:
		result.Total, result.Stale = data.Data.Total, data.Data.Stale
		for _, row := range data.Data.Items {
			if row.ModelName != upstream || row.Availability != 1 || row.ListingID <= 0 || row.ChannelID <= 0 || row.SupplierID <= 0 || (filterID > 0 && row.ChannelID != filterID) {
				continue
			}
			listing := row.A6MerchantListing
			listing.Kind, listing.Reference = "catalog", ""
			if endpoint != a6MarketURL {
				listing.Reference = fmt.Sprintf("listing:%d/channel:%d", row.ListingID, row.ChannelID)
			}
			listing.SourceURL = merchantLink(listing.SourceURL)
			if listing.SourceURL == "" {
				if endpoint == a6MarketURL {
					listing.SourceURL = "https://a6api.cc/?model=" + url.QueryEscape(upstream) + "#/market"
				} else {
					lookup := url.Values{"model": {upstream}, "channel_id": {strconv.FormatInt(row.ChannelID, 10)}}
					listing.SourceURL = endpoint + "?" + lookup.Encode()
				}
			}
			result.Items = append(result.Items, listing)
		}
	case data.Items != nil:
		result.Total = data.Total
		for _, row := range data.Items {
			link := merchantLink(row.URL)
			if row.Model != upstream || strings.TrimSpace(row.ID) == "" || strings.TrimSpace(row.Merchant) == "" || link == "" {
				continue
			}
			result.Items = append(result.Items, model.A6MerchantListing{Kind: "catalog", Reference: row.ID, ModelName: upstream, SupplierName: row.Merchant, SourceURL: link})
		}
	default:
		return nil, NewAppError(502, "返回内容不符合挂牌协议，请核对接口或手动标记")
	}
	return result, nil
}
