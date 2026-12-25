package protocol

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestLingxiAndOpenAIFitRelayContracts(t *testing.T) {
	for _, pkg := range []string{"lingxi-gateway", "openai-fit"} {
		t.Run(pkg, func(t *testing.T) {
			adapter := func(kind string) Adapter { return officialPackageAdapter(t, pkg+".yingce-plugin", pkg+"-"+kind) }
			create := func(a Adapter, req GenerationRequest, path, contentType string) RequestSpec {
				t.Helper()
				s, err := a.BuildCreate(t.Context(), RequestContext{Request: req})
				if err != nil || s.Path != path || s.Method != "POST" || s.ContentType != contentType || s.Auth.Type != "bearer" {
					t.Fatalf("create %s: %+v, %v", path, s, err)
				}
				return s
			}
			chat := adapter("chat")
			spec := create(chat, GenerationRequest{Model: "deepseek-test", Messages: []Message{{Role: "user", Content: "Hello"}}}, "/v1/chat/completions", "application/json")
			if manifestTestBody(t, spec)["model"] != "deepseek-test" {
				t.Fatal("lost upstream model")
			}
			r, err := chat.ParseCreate(t.Context(), []byte(`{"choices":[{"message":{"content":"Hello"}}],"usage":{"total_tokens":7}}`))
			if err != nil || r.Result == nil || r.Result.Text != "Hello" || r.Result.Usage["total_tokens"] == nil {
				t.Fatalf("chat: %+v %v", r, err)
			}

			img := adapter("image")
			request := GenerationRequest{Model: "gpt-image-2", Prompt: "test"}
			create(img, request, "/v1/images/generations", "application/json")
			request.Images = []MediaReference{{DataURL: "data:image/png;base64,aGk=", Role: "reference_image"}, {URL: "https://example.org/two.png", Role: "reference_image"}}
			s := create(img, request, "/v1/images/edits", "multipart/form-data")
			if len(s.Files) != 2 || s.Files[0].Name != "image" || s.Files[1].Name != "image" {
				t.Fatalf("edit files: %+v", s.Files)
			}
			request.Model = "gpt-image-2.5-flare-stable"
			s = create(img, request, "/v1/images/edits", "application/json")
			encoded, _ := json.Marshal(manifestTestBody(t, s)["images"])
			if len(s.Files) != 0 || !strings.Contains(string(encoded), `"image_url":"data:image/png;base64,aGk="`) {
				t.Fatalf("stable edit: %s %+v", encoded, s.Files)
			}
			r, err = img.ParseCreate(t.Context(), []byte(`{"data":[{"b64_json":"aGk="},{"url":"https://example.org/two.png"}]}`))
			if err != nil || r.Result == nil || len(r.Result.Images) != 2 || r.Result.Images[1].URL != request.Images[1].URL {
				t.Fatalf("image: %+v %v", r, err)
			}
			gem := adapter("gemini-image")
			request.Model = "gemini-nano-banana-2.1"
			request.Images = request.Images[:1]
			s = create(gem, request, "/v1beta/models/gemini-nano-banana-2.1:generateContent", "application/json")
			encoded, _ = json.Marshal(s.Body)
			if !strings.Contains(string(encoded), `"data":"aGk="`) || strings.Contains(string(encoded), "base64,") {
				t.Fatalf("Gemini input: %s", encoded)
			}
			r, err = gem.ParseCreate(t.Context(), []byte(`{"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"image/png","data":"aGk="}}]}}]}`))
			if err != nil || r.Result == nil || len(r.Result.Images) != 1 || r.Result.Images[0].DataURL != request.Images[0].DataURL {
				t.Fatalf("Gemini output: %+v %v", r, err)
			}

			video := adapter("video")
			request = GenerationRequest{Model: "seedance-2.5-albireo", Prompt: "test", Output: OutputOptions{Duration: 5, AspectRatio: "9:16", Resolution: "480p"}, Images: []MediaReference{{URL: "https://example.org/ref.jpg", Role: "reference_image"}}}
			s = create(video, request, "/v1/videos", "application/json")
			b := manifestTestBody(t, s)
			encoded, _ = json.Marshal(b)
			field := "images"
			if pkg == "openai-fit" {
				field = "image_urls"
			}
			if b["ratio"] != "9:16" || b["resolution"] != "480p" || b["model"] != request.Model || !strings.Contains(string(encoded), `"seconds":5`) || !strings.Contains(string(encoded), `"`+field+`":["https://example.org/ref.jpg"]`) || b["duration"] != nil || b["size"] != nil {
				t.Fatalf("video: %s", encoded)
			}
			if pkg == "openai-fit" {
				for _, tc := range []struct{ model, key, value string }{
					{"seedance 2.0 mini-GT", "content", `"role":"first_frame"`},
					{"wan3.0-video", "media", `"type":"first_frame"`},
					{"kling-4.5-girtab", "image_url", "https://example.org/ref.jpg"},
					{"minimax H3-self", "ref_image_0", "https://example.org/ref.jpg"},
				} {
					request.Model = tc.model
					request.Images[0].Role = "first_frame"
					payload := manifestTestBody(t, create(video, request, "/v1/videos", "application/json"))
					media, _ := json.Marshal(payload[tc.key])
					if !strings.Contains(string(media), tc.value) || payload["image_urls"] != nil || (tc.model == "wan3.0-video" && (payload["resolution"] != "480P" || payload["seconds"] != nil)) {
						t.Fatalf("%s: %+v", tc.model, payload)
					}
				}
			}
			r, err = video.ParseCreate(t.Context(), []byte(`{"id":"task_123","status":"queued"}`))
			if err != nil || r.TaskID != "task_123" || r.Status == StatusSucceeded {
				t.Fatalf("submit: %+v %v", r, err)
			}
			task := PollContext{TaskID: r.TaskID}
			s, err = video.BuildPoll(t.Context(), task)
			if err != nil || s.Method != "GET" || s.Path != "/v1/videos/task_123" {
				t.Fatalf("poll: %+v %v", s, err)
			}
			done, err := video.ParsePoll(t.Context(), task, []byte(`{"id":"task_123","status":"completed","video_url":"https://example.org/done.mp4"}`))
			if err != nil || done.Status != StatusSucceeded {
				t.Fatalf("video result: %+v %v", done, err)
			}
			if pkg == "openai-fit" && done.Result != nil {
				t.Fatal("openai.fit must download via /content even when a temporary URL is present")
			}
			if pkg == "lingxi-gateway" && (done.Result == nil || len(done.Result.Videos) != 1 || done.Result.Videos[0].URL != "https://example.org/done.mp4") {
				t.Fatal("missing Lingxi video result")
			}
			failed, err := video.ParsePoll(t.Context(), task, []byte(`{"status":"failed","error":{"code":"video_generation_failed","message":"invalid fps"}}`))
			if err != nil || failed.Status != StatusFailed || failed.Message != "invalid fps" {
				t.Fatalf("upstream failure: %+v %v", failed, err)
			}
			s, err = video.(ResultAdapter).BuildResult(t.Context(), task)
			if err != nil || s.Path != "/v1/videos/task_123/content" || s.Method != "GET" || s.Auth.Type != "bearer" {
				t.Fatalf("download: %+v %v", s, err)
			}
		})
	}
}
