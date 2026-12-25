package database

import (
	"testing"

	"yingce/backend/internal/model"
)

func TestOfficialLibraryStorageBackfillsManagedOriginalsOnly(t *testing.T) {
	db, err := Open(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&model.OfficialAsset{}, &model.OfficialAssetRecommendation{}); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		"CREATE TABLE resources (id TEXT PRIMARY KEY, user_id TEXT)",
		"INSERT INTO resources VALUES ('catalog','admin'), ('private','admin'), ('recommendation','admin'), ('other','uploader')",
		"INSERT INTO official_assets (id,resource_id,created_by) VALUES ('one','catalog','admin'), ('two','recommendation','admin'), ('three','other','admin')",
		"INSERT INTO official_asset_recommendations (id,official_asset_id) VALUES ('submitted','two')",
	} {
		if err = db.Exec(q).Error; err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 2; i++ {
		if err = db.Transaction(migrateOfficialLibraryStorage); err != nil {
			t.Fatal(err)
		}
		var chargedToPlatform []string
		if err = db.Model(&model.Resource{}).Where("official_library_source = TRUE").Pluck("id", &chargedToPlatform).Error; err != nil {
			t.Fatal(err)
		}
		if len(chargedToPlatform) != 1 || chargedToPlatform[0] != "catalog" {
			t.Fatalf("unexpected platform resources: %v", chargedToPlatform)
		}
	}
}
