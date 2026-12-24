package app

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"yingce/backend/internal/outbound"
)

// Only follow an unambiguous, public, read-only listing operation on the same origin.
func discoverMerchantEndpoint(ctx context.Context, base string) string {
	spec, err := merchantEndpoint(base, "/openapi.json")
	if err != nil {
		return ""
	}
	if _, err := outbound.ValidateCustomRelayURL(spec); err != nil {
		return ""
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, spec, nil)
	if err != nil {
		return ""
	}
	req.Header.Set("Accept", "application/json")
	resp, err := merchantPublicClient.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return ""
	}
	type parameter struct{ Name, In string }
	type resource struct {
		Parameters []parameter
		Get        *struct {
			OperationID string
			Parameters  []parameter
			Security    []json.RawMessage
			Listings    bool `json:"x-merchant-listings"`
		}
	}
	var doc struct {
		OpenAPI  string
		Security []json.RawMessage
		Paths    map[string]resource
		Servers  []struct{ URL string }
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&doc) != nil || !strings.HasPrefix(doc.OpenAPI, "3.") {
		return ""
	}
	prefix := ""
	if len(doc.Servers) > 0 {
		prefix = strings.TrimSuffix(doc.Servers[0].URL, "/")
		if prefix != "" && (!strings.HasPrefix(prefix, "/") || strings.HasPrefix(prefix, "//") || strings.ContainsAny(prefix, "?#{}\\")) {
			return ""
		}
	}
	match := ""
	for path, entry := range doc.Paths {
		op := entry.Get
		if op == nil || len(op.Security) > 0 || (op.Security == nil && len(doc.Security) > 0) {
			continue
		}
		if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.ContainsAny(path, "?#{}\\") {
			continue
		}
		name := strings.ToLower(path + " " + op.OperationID)
		hasMerchant := strings.Contains(name, "merchant") || strings.Contains(name, "supplier") || strings.Contains(name, "marketplace")
		hasListings := strings.Contains(name, "listing") || strings.Contains(name, "offer")
		if !op.Listings && !(hasMerchant && hasListings) {
			continue
		}
		modelQuery := false
		for _, p := range append(entry.Parameters, op.Parameters...) {
			if p.In == "query" && p.Name == "model" {
				modelQuery = true
			}
		}
		if !modelQuery {
			continue
		}
		if match != "" {
			return ""
		}
		match, err = merchantEndpoint(base, prefix+path)
		if err != nil {
			return ""
		}
	}
	return match
}
