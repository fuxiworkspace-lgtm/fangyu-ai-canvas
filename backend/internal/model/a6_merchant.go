package model

// A6MerchantListing is an administrator's reference to a supplier's public listing.
type A6MerchantListing struct {
	ListingID    int64  `json:"listing_id"`
	SupplierID   int64  `json:"supplier_id"`
	ChannelID    int64  `json:"channel_id"`
	ModelName    string `json:"model_name"`
	SupplierName string `json:"supplier_name"`
	ChannelName  string `json:"channel_name"`
	Description  string `json:"description"`
}
