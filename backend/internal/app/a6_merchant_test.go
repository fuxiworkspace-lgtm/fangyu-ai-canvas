package app

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"yingce/backend/internal/model"
)

type a6TestTransport func(*http.Request) (*http.Response, error)

func (f a6TestTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestA6MerchantMarkLifecycle(t *testing.T) {
	svc, db := newChannelModelTestService(t)
	if err := db.AutoMigrate(&model.SystemSetting{}); err != nil {
		t.Fatal(err)
	}
	channel := model.ModelChannel{ID: "a6-test", Scope: model.ChannelScopeSystem, Enabled: true, BaseURL: "https://a6api.cc/v1", ModelsJSON: "[]"}
	item := model.ChannelModel{ID: "marked-model", ChannelID: channel.ID, ModelKey: "local-alias", ProviderModelKey: "upstream-1"}
	for _, record := range []any{&channel, &item} {
		if err := db.Create(record).Error; err != nil {
			t.Fatal(err)
		}
	}
	admin := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	ctx := context.Background()
	original := a6PublicClient
	t.Cleanup(func() { a6PublicClient = original })
	a6PublicClient = &http.Client{Transport: a6TestTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host != "a6api.cc" || req.URL.Query().Get("model") != "upstream-1" || req.Header.Get("Authorization") != "" {
			t.Fatalf("unexpected public request: %v", req.URL)
		}
		const body = `{"success":true,"data":{"total":3,"stale":true,"items":[{"model_name":"upstream-1","listing_availability":1,"listing_id":11,"channel_id":12,"supplier_id":13,"description":"public note"},{"model_name":"another","listing_availability":1,"listing_id":21,"channel_id":22,"supplier_id":23},{"model_name":"upstream-1","listing_availability":0,"listing_id":31,"channel_id":32,"supplier_id":33}]}}`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})}
	if _, err := svc.AdminA6Listings(ctx, nil, channel.ID, item.ID, "upstream-1", 1); err == nil {
		t.Fatal("non-admin obtained listings")
	}
	if _, err := svc.AdminA6Listings(ctx, admin, channel.ID, item.ID, "local-alias", 1); err == nil {
		t.Fatal("accepted product alias as upstream")
	}
	page, err := svc.AdminA6Listings(ctx, admin, channel.ID, item.ID, "upstream-1", 1)
	if err != nil || len(page.Items) != 1 || !page.Stale {
		t.Fatalf("search: %+v %v", page, err)
	}
	if _, err := svc.SetAdminA6Mark(ctx, admin, channel.ID, item.ID, "upstream-1", 11, 99); err == nil {
		t.Fatal("accepted mismatched channel")
	}
	if _, err := svc.SetAdminA6Mark(ctx, admin, channel.ID, item.ID, "upstream-1", 11, 12); err != nil {
		t.Fatal(err)
	}
	load := func() model.ChannelModel {
		t.Helper()
		items, err := svc.AdminChannelModels(admin, channel.ID)
		if err != nil || len(items) != 1 {
			t.Fatalf("list: %v", err)
		}
		return items[0]
	}
	saved := load()
	if !saved.A6Market || saved.A6Marks["upstream-1"].SupplierID != 13 || saved.PriceVersion != item.PriceVersion || saved.Enabled != item.Enabled {
		t.Fatalf("saved model: %+v", saved)
	}
	data, _ := json.Marshal(saved)
	if strings.Contains(string(data), "public note") {
		t.Fatal("merchant details leaked through non-admin serialization")
	}
	renamed := []model.ChannelModel{{ID: item.ID, ProviderModelKey: "other-upstream"}}
	if err := svc.attachA6Marks(&channel, renamed); err != nil || len(renamed[0].A6Marks) != 0 {
		t.Fatal("old mark shown for renamed upstream")
	}
	if _, err := svc.SetAdminA6Mark(ctx, admin, channel.ID, item.ID, "upstream-1", 0, 0); err != nil {
		t.Fatal(err)
	}
	if len(load().A6Marks) != 0 {
		t.Fatal("cleared mark reappeared")
	}
}

func TestA6MarkerRequiresA6HostAndResolvesTierSKU(t *testing.T) {
	if a6MarketChannel("https://a6api.cc.example.org/v1") || a6MarketChannel("http://a6api.cc/v1") || !a6MarketChannel("https://a6api.cc/v1") {
		t.Fatal("wrong marketplace host detection")
	}
	item := model.ChannelModel{ModelKey: "fallback", PriceTiers: []model.ChannelModelPriceTier{{ProviderModelKey: "another-sku"}}}
	if !a6HasModel(&item, "another-sku") || !a6HasModel(&item, "fallback") || a6HasModel(&item, "") {
		t.Fatal("wrong upstream selection")
	}
}
