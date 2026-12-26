package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
	"time"

	"yingce/backend/internal/protocol"
)

func TestOpenAIFitMusicContract(t *testing.T) {
	const id = "openai-fit-music"
	a := imageParameterTestAdapter(t, "openai-fit", id)
	if declarativeProtocolPollPolicy("audio", a.Metadata().PollIntervalSeconds).Interval != 7*time.Second {
		t.Fatal("music poll interval")
	}
	for _, tc := range []struct {
		model   string
		options map[string]any
		body    string // empty for rejected input
	}{
		{"suno-v6", nil, `{"model":"suno-v6","mode":"simple","prompt":"test"}`},
		{"suno-aladfar", map[string]any{"mode": "advanced", "lyrics": "lyrics", "title": "title", "tags": "style", "duration": 120, "prompt": "optional"}, `{"model":"suno-aladfar","mode":"advanced","lyrics":"lyrics","title":"title","tags":"style","duration":120,"prompt":"optional"}`},
		{"suno-v6", map[string]any{"mode": "advanced", "tags": "ambient", "instrumental": true}, `{"model":"suno-v6","mode":"advanced","tags":"ambient","instrumental":true}`},
		{"suno-aladfar", map[string]any{"mode": "agent", "attached_styles": "style", "attached_lyrics": "ref"}, `{"model":"suno-aladfar","mode":"agent","prompt":"test","attached_styles":"style","attached_lyrics":"ref"}`},
		{"suno-v6", map[string]any{"mode": "agent"}, ""},
		{"suno-v6", map[string]any{"mode": "advanced", "lyrics": "test", "duration": 120}, ""},
		{"suno-aladfar", map[string]any{"mode": "advanced", "duration": 12.5, "lyrics": "test"}, ""},
		{"suno-aladfar", map[string]any{"mode": "advanced", "tags": "ambient"}, ""},
	} {
		r := protocol.GenerationRequest{Model: tc.model, Prompt: "test", ProviderOptions: map[string]map[string]any{id: tc.options}}
		spec, err := a.BuildCreate(t.Context(), protocol.RequestContext{Request: r})
		if tc.body == "" {
			if err == nil {
				t.Fatalf("accepted %+v", tc)
			}
			continue
		}
		var want, got map[string]any
		raw, _ := json.Marshal(spec.Body)
		if err != nil || json.Unmarshal(raw, &got) != nil || json.Unmarshal([]byte(tc.body), &want) != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("%s %v: got %s, want %s, err %v", tc.model, tc.options, raw, tc.body, err)
		}
	}
	failed, err := a.ParsePoll(t.Context(), protocol.PollContext{TaskID: "s1"}, []byte(`{"status":"failed","error":{"code":"task_failed","message":"provider refused"}}`))
	if err != nil || failed.Status != protocol.StatusFailed || failed.Message != "provider refused" {
		t.Fatalf("failed: %+v %v", failed, err)
	}
}

func TestMusicStudioOfflineCheck(t *testing.T) {
	a := imageParameterTestAdapter(t, "openai-fit", "openai-fit-music")
	for model, want := range map[string]int{"suno-v6": 6, "suno-aladfar": 7} {
		checks, err := checkMusicContract(t.Context(), a, model)
		if err != nil || len(checks) != want {
			t.Fatalf("%s: checks=%v err=%v", model, checks, err)
		}
	}
}

func TestOpenAIFitMusicDownloadsEveryVersion(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	a := imageParameterTestAdapter(t, "openai-fit", "openai-fit-music")
	submits, polls, downloads := 0, 0, 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test-key" {
			http.Error(w, "authentication required", 401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/audio/generations":
			submits++
			_, _ = w.Write([]byte(`{"task_id":"s1","status":"queued"}`))
		case "GET /v1/audio/generations/s1":
			polls++
			if polls == 1 {
				_, _ = w.Write([]byte(`{"status":"in_progress"}`))
				return
			}
			_, _ = w.Write([]byte(`{"status":"completed","url":"/v1/tasks/s1/artifacts/audio-0/content","audios":[{"index":0,"url":"/v1/tasks/s1/artifacts/audio-0/content"},{"index":1,"url":"/v1/tasks/s1/artifacts/audio-1/content"}]}`))
		case "GET /v1/tasks/s1/artifacts/audio-0/content", "GET /v1/tasks/s1/artifacts/audio-1/content":
			downloads++
			w.Header().Set("Content-Type", "audio/mpeg")
			_, _ = w.Write([]byte("ID3-fixture-" + r.URL.Path))
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	result, err := runProtocolAdapterTaskWithPolicy(t.Context(), canvasGenerationInput{Mode: "audio", Prompt: "test", Config: providerConfig{BaseURL: upstream.URL + "/v1", APIKey: "test-key", Model: "suno-aladfar", InterfaceType: "openai-fit-music"}}, a, fastVideoPollPolicy())
	if err != nil {
		t.Fatal(err)
	}
	clips, ok := result["audios"].([]any)
	if !ok || len(clips) != 2 || !reflect.DeepEqual(result["audio"], clips[0]) || reflect.DeepEqual(clips[0], clips[1]) || submits != 1 || polls != 2 || downloads != 2 {
		t.Fatalf("submit/poll/download %d/%d/%d; clips %v", submits, polls, downloads, clips)
	}
}
