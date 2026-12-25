package repository

import (
	"testing"
	"time"

	"yingce/backend/internal/model"
)

func TestOfficialOriginalsAndPersonalImportsHaveSeparateStorage(t *testing.T) {
	r := objectTestRepository(t)
	if err := r.db.AutoMigrate(&model.OfficialAsset{}, &model.OfficialAssetImport{}, &model.Asset{}, &model.AssetVersion{}, &model.AssetRepresentation{}, &model.VoiceProfile{}); err != nil {
		t.Fatal(err)
	}
	create := func(value any) {
		t.Helper()
		if err := r.db.Create(value).Error; err != nil {
			t.Fatal(err)
		}
	}
	assertBytes := func(user string, want int64) {
		t.Helper()
		got, err := r.UserStoredFileBytes(user)
		if err != nil || got != want {
			t.Fatalf("%s: got %d, want %d, err %v", user, got, want, err)
		}
	}
	src := &model.Resource{ID: "cover", UserID: "admin", ObjectKey: "original.jpg", Size: 500, Status: model.ResourceStatusReady}
	create(src)
	create(&model.Resource{ID: "private", UserID: "admin", ObjectKey: "private.mp4", Size: 90, Status: model.ResourceStatusReady})
	assertBytes("admin", 590)
	if err := r.CreateOfficialAsset(&model.OfficialAsset{ID: "entry", ResourceID: "cover", CreatedBy: "admin", Status: model.OfficialAssetStatusDraft}); err != nil {
		t.Fatal(err)
	}
	// 元数据回写不应覆盖官方原件标记。
	if err := r.SaveResource(src); err != nil {
		t.Fatal(err)
	}
	assertBytes("admin", 90)
	assertBytes("viewer", 0)
	for _, user := range []string{"alice", "bob"} {
		a := &model.Asset{ID: user, UserID: user, PayloadJSON: `{"data":{"resourceId":"cover"}}`}
		v := &model.AssetVersion{ID: user, AssetID: user, Version: 1}
		rep := &model.AssetRepresentation{ID: user, AssetVersionID: user, TaskID: user, ResourceID: "cover", Role: "primary"}
		rec := &model.OfficialAssetImport{ID: user, OfficialAssetID: "entry", Scope: "library", OwnerID: user, AssetID: user}
		if err := r.CreateImportedLibraryAsset(a, v, rep, rec); err != nil {
			t.Fatal(err)
		}
		assertBytes(user, 500)
	}
	create(&model.Asset{ID: "legacy", UserID: "admin", PayloadJSON: `{"data":{"storageKey":"resource:cover"}}`})
	assertBytes("admin", 590)
	if err := r.db.Delete(&model.Asset{}, "id = ?", "alice").Error; err != nil {
		t.Fatal(err)
	}
	assertBytes("alice", 0)
	assertBytes("bob", 500)
	create(&model.Resource{ID: "next", UserID: "admin", ObjectKey: "next.jpg", Size: 400, Status: model.ResourceStatusReady})
	if _, err := r.UpdateOfficialAssetFields("entry", "admin", map[string]any{"resource_id": "next"}); err != nil {
		t.Fatal(err)
	}
	if err := r.SoftDeleteOfficialAsset("entry", time.Now()); err != nil {
		t.Fatal(err)
	}
	assertBytes("admin", 590)
	assertBytes("bob", 500)
}
