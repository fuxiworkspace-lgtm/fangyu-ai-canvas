package app

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"yingce/backend/internal/model"
)

func TestGenericMerchantCatalogAndManualMark(t *testing.T) {
	svc, db := newChannelModelTestService(t)
	admin := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	site := model.ChannelWebsite{ID: "new-site", Scope: model.ChannelScopeSystem, BaseURL: "https://8.8.8.8/v1"}
	channel := model.ModelChannel{ID: "new-channel", WebsiteID: site.ID, Scope: model.ChannelScopeSystem, BaseURL: site.BaseURL, ModelsJSON: "[]"}
	item := model.ChannelModel{ID: "model", ChannelID: channel.ID, ModelKey: "product", ProviderModelKey: "upstream"}
	for _, record := range []any{&site, &channel, &item} {
		if err := db.Create(record).Error; err != nil {
			t.Fatal(err)
		}
	}
	ctx := context.Background()
	original := merchantPublicClient
	t.Cleanup(func() { merchantPublicClient = original })
	const ref = "https://shop.example/listing/13"
	publishSchema := false
	merchantPublicClient = &http.Client{Transport: a6TestTransport(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Authorization") != "" || r.URL.Host != "8.8.8.8" || (r.URL.Path != "/openapi.json" && r.URL.Query().Get("model") != "upstream") {
			t.Fatalf("public request %v", r.URL)
		}
		status, body := 404, ""
		if publishSchema && r.URL.Path == "/openapi.json" {
			status, body = 200, `{"openapi":"3.0.1","paths":{"/public/offers":{"get":{"operationId":"merchantListings","parameters":[{"name":"model","in":"query"}]}}}}`
		}
		if r.URL.Path == "/public/offers" {
			status = 200
			body = `{"total":1,"items":[{"id":"item","model":"upstream","merchant":"Shop","url":"https://shop.example/listing/13"},{"id":"other","model":"wrong","merchant":"Other","url":"https://shop.example/2"}]}`
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})}
	if _, err := svc.TestMerchantSite(ctx, nil, site.ID, "upstream"); err == nil {
		t.Fatal("nonadmin can probe")
	}
	absent, err := svc.TestMerchantSite(ctx, admin, site.ID, "upstream")
	if err != nil || !absent.Unsupported {
		t.Fatalf("absent: %+v %v", absent, err)
	}
	input := "/public/offers"
	publishSchema = true
	discovered, err := svc.TestMerchantSite(ctx, admin, site.ID, "upstream")
	if err != nil || discovered.Unsupported || len(discovered.Items) != 1 {
		t.Fatalf("OpenAPI discovery: %+v %v", discovered, err)
	}
	publishSchema = false
	if _, err := svc.MerchantSiteConfig(admin, site.ID, &input); err != nil {
		t.Fatal(err)
	}
	if got, err := svc.MerchantSiteConfig(admin, site.ID, nil); err != nil || got != input {
		t.Fatal(got, err)
	}
	found, err := svc.AdminA6Listings(ctx, admin, channel.ID, item.ID, "upstream", 1)
	if err != nil || len(found.Items) != 1 || found.Items[0].SourceURL != ref || found.Unsupported {
		t.Fatalf("automatic: %+v %v", found, err)
	}
	if _, err := svc.SetMerchantReference(ctx, admin, channel.ID, item.ID, "upstream", "other", 1); err == nil {
		t.Fatal("wrong reference saved")
	}
	if _, err := svc.SetMerchantReference(ctx, admin, channel.ID, item.ID, "upstream", "item", 1); err != nil {
		t.Fatal(err)
	}
	load := func() *model.A6MerchantListing {
		rows, err := svc.AdminChannelModels(admin, channel.ID)
		if err != nil || len(rows) != 1 {
			t.Fatal(rows, err)
		}
		if mark, ok := rows[0].A6Marks["upstream"]; ok {
			return &mark
		}
		return nil
	}
	if m := load(); m == nil || m.Kind != "catalog" || m.SourceURL != ref {
		t.Fatal(m)
	}
	if _, err := svc.SetManualMerchant(nil, channel.ID, item.ID, "upstream", "手填", ref); err == nil {
		t.Fatal("nonadmin wrote mark")
	}
	if _, err := svc.SetManualMerchant(admin, channel.ID, item.ID, "product", "手填", ref); err == nil {
		t.Fatal("wrong upstream")
	}
	for _, u := range []string{"javascript:alert(1)", "https://user:pass@shop.example/a", "//example.org/a", "https://example.org\\@other/"} {
		if _, err := svc.SetManualMerchant(admin, channel.ID, item.ID, "upstream", "手填", u); err == nil {
			t.Fatal("accepted invalid source", u)
		}
	}
	if _, err := svc.SetManualMerchant(admin, channel.ID, item.ID, "upstream", "手填", ref); err != nil {
		t.Fatal(err)
	}
	if m := load(); m == nil || m.Kind != "manual" || m.SupplierName != "手填" || m.SourceURL != ref {
		t.Fatal(m)
	}
	other := channel
	other.BaseURL = "https://other.example/v1"
	items := []model.ChannelModel{item}
	if err := svc.attachA6Marks(&other, items); err != nil || len(items[0].A6Marks) > 0 {
		t.Fatal("mark carried over to another gateway")
	}
	if _, err := svc.SetAdminA6Mark(ctx, admin, channel.ID, item.ID, "upstream", 0, 0); err != nil || load() != nil {
		t.Fatal("clear failed", err)
	}
}

func TestMerchantCatalogURLs(t *testing.T) {
	for _, s := range []string{"//unknown.example/offers", "http://example.org/", "https://user:pass@example.org/search", "/offers?token=hidden", "/offers#fragment"} {
		if _, err := merchantEndpoint("https://example.org/v1", s); err == nil {
			t.Fatal("accepted", s)
		}
	}
}
