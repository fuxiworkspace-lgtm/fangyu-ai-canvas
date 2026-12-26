package app

import (
	"context"
	"fmt"
	"net/http"

	"yingce/backend/internal/model"
	"yingce/backend/internal/protocol"
)

// CheckAdminMusicProtocol exercises the selected installed release entirely in memory.
func (s *Service) CheckAdminMusicProtocol(ctx context.Context, actor *model.User, channelID string, req ChannelModelRequest) ([]string, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	channel, err := s.adminSystemChannel(channelID)
	if err != nil {
		return nil, err
	}
	release, err := selectModelRelease(s.protocolRegistry(), req.Protocol, req.ProtocolRelease)
	if err != nil {
		return nil, err
	}
	_, upstream, capability, id, err := normalizeChannelModelContractWithRegistry(release.Registry, channel, req)
	if err != nil {
		return nil, err
	}
	if id != "openai-fit-music" || capability != "audio" || (upstream != "suno-v6" && upstream != "suno-aladfar") {
		return nil, BadAuthRequest("请选择已适配的 Suno 音乐协议和上游型号")
	}
	if _, err := NormalizeModelCapabilityConfigForModel(capability, string(id), upstream, req.CapabilityConfig, release.Registry); err != nil {
		return nil, err
	}
	adapter, _ := release.Registry.Resolve(string(id))
	return checkMusicContract(ctx, adapter, upstream)
}

func checkMusicContract(ctx context.Context, adapter protocol.Adapter, upstream string) ([]string, error) {
	modes := []string{"simple", "advanced"}
	if upstream == "suno-aladfar" {
		modes = append(modes, "agent")
	}
	request := protocol.GenerationRequest{Model: upstream, Capability: "audio", Prompt: "工作室联调"}
	for _, mode := range modes {
		params := map[string]any{"mode": mode}
		if mode == "advanced" {
			params["tags"], params["instrumental"] = "ambient", true
			if upstream == "suno-aladfar" {
				params["duration"] = 10
			}
		}
		request.ProviderOptions = map[string]map[string]any{"openai-fit-music": params}
		spec, err := adapter.BuildCreate(ctx, protocol.RequestContext{Request: request})
		if err != nil {
			return nil, BadAuthRequest(fmt.Sprintf("%s 参数校验失败：%v", mode, err))
		}
		body, ok := spec.Body.(map[string]any)
		if spec.Method != http.MethodPost || spec.Path != "/v1/audio/generations" || !ok || body["model"] != upstream || body["mode"] != mode {
			return nil, BadAuthRequest(mode + " 模式的创建路径或参数不匹配")
		}
	}
	receipt, err := adapter.ParseCreate(ctx, []byte(`{"task_id":"check","status":"queued"}`))
	if err != nil || receipt.TaskID != "check" {
		return nil, BadAuthRequest("排队回执未解析出任务 ID")
	}
	poll := protocol.PollContext{TaskID: receipt.TaskID, Model: upstream, Request: request}
	spec, err := adapter.BuildPoll(ctx, poll)
	if err != nil || spec.Method != http.MethodGet || spec.Path != "/v1/audio/generations/check" {
		return nil, BadAuthRequest("任务查询路径不匹配")
	}
	done, err := adapter.ParsePoll(ctx, poll, []byte(`{"status":"completed","audios":[{"url":"/v1/tasks/check/artifacts/audio-0/content"}]}`))
	if err != nil || done.Status != protocol.StatusSucceeded || done.Result == nil || len(done.Result.Audios) != 1 || done.Result.Audios[0].URL != "/v1/tasks/check/artifacts/audio-0/content" {
		return nil, BadAuthRequest("完成回执未解析出音频")
	}
	failed, err := adapter.ParsePoll(ctx, poll, []byte(`{"status":"failed","error":{"message":"fixture"}}`))
	if err != nil || failed.Status != protocol.StatusFailed || failed.Message != "fixture" {
		return nil, BadAuthRequest("失败回执未解析出错误原因")
	}
	return append(modes, "任务回执", "查询路径", "音频结果", "失败原因"), nil
}
