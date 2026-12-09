package openai

import (
	"fmt"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"

	"github.com/MoeForge/moego/ojson"
	"github.com/gin-gonic/gin"
)

func OaiResponsesHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	defer service.CloseResponseBodyGracefully(resp)

	// read response body
	var responsesResponse dto.OpenAIResponsesResponse
	responseBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, types.NewOpenAIError(err, types.ErrorCodeReadResponseBodyFailed, http.StatusInternalServerError)
	}
	err = common.Unmarshal(responseBody, &responsesResponse)
	if err != nil {
		return nil, types.NewOpenAIError(err, types.ErrorCodeBadResponseBody, http.StatusInternalServerError)
	}
	if oaiError := responsesResponse.GetOpenAIError(); oaiError != nil && oaiError.Type != "" {
		return nil, types.WithOpenAIError(*oaiError, resp.StatusCode)
	}

	info.ObserveResponseModel(responsesResponse.Model)
	responseBody = rewriteSGLangResponsesCreatedAt(info, responseBody, "created_at", responsesResponse.CreatedAt)

	// 写入新的 response body
	service.IOCopyBytesGracefully(c, resp, responseBody)

	// compute usage
	usage := &dto.Usage{}
	service.ApplyResponsesUsage(usage, responsesResponse.Usage)
	// Count actual tool invocations from Output (not tool declarations).
	for _, output := range responsesResponse.Output {
		switch output.Type {
		case dto.BuildInCallWebSearchCall:
			info.CountBillableToolCall(dto.BuildInCallWebSearchCall, "")
		case dto.BuildInCallFileSearchCall:
			info.CountBillableToolCall(dto.BuildInCallFileSearchCall, "")
		case dto.BuildInCallFunctionCall:
			info.CountBillableToolCall(dto.BuildInCallFunctionCall, output.Name)
		}
	}
	info.ApplyVendorToolUsage(responseBody)

	imageCounter := &relaycommon.ImageGenerationCallCounter{}
	for i := range responsesResponse.Output {
		imageCounter.Observe(&responsesResponse.Output[i], &i)
	}
	imageCounter.Commit(info)

	return usage, nil
}

// allowedResponsesStreamEvents matches the OpenAI Responses API SSE event contract
// enforced by strict client accumulators (e.g. @openai/agents in WorkBuddy), plus
// legacy "response.done". Non-standard upstream events (such as response.metadata,
// response.rate_limits.updated, or vendor debug frames) are dropped at the gateway.
var allowedResponsesStreamEvents = map[string]struct{}{
	"response.created":                                {},
	"response.queued":                                 {},
	"response.in_progress":                            {},
	"response.completed":                              {},
	"response.done":                                   {},
	"response.failed":                                 {},
	"response.incomplete":                             {},
	"response.output_item.added":                      {},
	"response.output_item.done":                       {},
	"response.content_part.added":                     {},
	"response.content_part.done":                      {},
	"response.output_text.delta":                      {},
	"response.output_text.done":                       {},
	"response.output_text.annotation.added":           {},
	"response.refusal.delta":                          {},
	"response.refusal.done":                           {},
	"response.function_call_arguments.delta":          {},
	"response.function_call_arguments.done":           {},
	"response.custom_tool_call_input.delta":           {},
	"response.custom_tool_call_input.done":            {},
	"response.mcp_call_arguments.delta":               {},
	"response.mcp_call_arguments.done":                {},
	"response.shell_call_command.added":               {},
	"response.shell_call_command.delta":               {},
	"response.shell_call_command.done":                {},
	"response.shell_call_output_content.delta":        {},
	"response.shell_call_output_content.done":         {},
	"response.reasoning_text.delta":                   {},
	"response.reasoning_text.done":                    {},
	"response.reasoning_summary_part.added":           {},
	"response.reasoning_summary_part.done":            {},
	"response.reasoning_summary_text.delta":           {},
	"response.reasoning_summary_text.done":            {},
	"response.code_interpreter_call_code.delta":       {},
	"response.code_interpreter_call_code.done":        {},
	"response.code_interpreter_call.in_progress":      {},
	"response.code_interpreter_call.interpreting":     {},
	"response.code_interpreter_call.completed":        {},
	"response.file_search_call.in_progress":           {},
	"response.file_search_call.searching":             {},
	"response.file_search_call.completed":             {},
	"response.web_search_call.in_progress":            {},
	"response.web_search_call.searching":              {},
	"response.web_search_call.completed":              {},
	"response.image_generation_call.in_progress":      {},
	"response.image_generation_call.generating":       {},
	"response.image_generation_call.partial_image":    {},
	"response.image_generation_call.completed":        {},
	"response.mcp_call.in_progress":                   {},
	"response.mcp_call.completed":                     {},
	"response.mcp_call.failed":                        {},
	"response.mcp_list_tools.in_progress":             {},
	"response.mcp_list_tools.completed":               {},
	"response.mcp_list_tools.failed":                  {},
	"response.audio.delta":                            {},
	"response.audio.done":                             {},
	"response.audio.transcript.delta":                 {},
	"response.audio.transcript.done":                  {},
	"response.compaction.compacting":                  {},
	"keepalive":                                       {},
	"error":                                           {},
}

func IsAllowedResponsesStreamEvent(eventType string) bool {
	_, ok := allowedResponsesStreamEvents[eventType]
	return ok
}

func OaiResponsesStreamHandler(c *gin.Context, info *relaycommon.RelayInfo, resp *http.Response) (*dto.Usage, *types.NewAPIError) {
	if resp == nil || resp.Body == nil {
		logger.LogError(c, common.LogText("invalid response or response body"))
		return nil, types.NewError(fmt.Errorf("invalid response"), types.ErrorCodeBadResponse)
	}

	defer service.CloseResponseBodyGracefully(resp)

	accumulator := service.NewResponsesUsageAccumulator(info)
	var droppedTypes map[string]struct{}

	helper.StreamScannerHandler(c, resp, info, func(data string, sr *helper.StreamResult) {

		// 检查当前数据是否包含 completed 状态和 usage 信息
		var streamResponse dto.ResponsesStreamResponse
		if err := common.UnmarshalJsonStr(data, &streamResponse); err != nil {
			logger.LogError(c, common.LogText("failed to unmarshal stream response: %s", err.Error()))
			sr.Error(err)
			return
		}
		if !IsAllowedResponsesStreamEvent(streamResponse.Type) {
			if droppedTypes == nil {
				droppedTypes = make(map[string]struct{}, 2)
			}
			if _, logged := droppedTypes[streamResponse.Type]; !logged {
				droppedTypes[streamResponse.Type] = struct{}{}
				logger.LogDebug(c, "dropped non-standard responses SSE event type=%q", streamResponse.Type)
			}
			return
		}
		if streamResponse.Response != nil {
			data = string(rewriteSGLangResponsesCreatedAt(info, []byte(data), "response.created_at", streamResponse.Response.CreatedAt))
		}
		accumulator.Observe(&streamResponse, common.StringToByteSlice(data))
		if err := helper.ResponseChunkData(c, streamResponse, data); err != nil {
			sr.Stop(err)
			return
		}
		if (streamResponse.Type == "response.completed" || streamResponse.Type == "response.done") &&
			streamResponse.Response != nil && info.StreamStatus.ResponseOutcome() == string(relaycommon.ResponseOutcomeCompleted) {
			sr.Done()
		}
	})

	common.SetContextKey(c, constant.ContextKeyResponseStreamStatus, info.StreamStatus)
	info.StreamStatus.RequireTerminal()
	return accumulator.Finish(), nil
}

func rewriteSGLangResponsesCreatedAt(info *relaycommon.RelayInfo, payload []byte, path string, createdAt dto.IntValue) []byte {
	if info.GetChannelType() != constant.ChannelTypeSGLang {
		return payload
	}
	if !ojson.GetBytes(payload, path).Exists() {
		return payload
	}
	patched, err := ojson.SetBytes(payload, path, int(createdAt))
	if err != nil {
		return payload
	}
	return patched
}
