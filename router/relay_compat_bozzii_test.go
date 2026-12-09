package router

import (
	"net/http"
	"net/http/httptest"
	"testing"

	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizeCompatRelayPath(t *testing.T) {
	cases := []struct {
		in       string
		want     string
		changed  bool
		wantMode int
	}{
		{"/v1/responses/chat/completions", "/v1/chat/completions", true, relayconstant.RelayModeChatCompletions},
		{"/v1/messages/chat/completions", "/v1/chat/completions", true, relayconstant.RelayModeChatCompletions},
		{"/v1/v1/chat/completions", "/v1/chat/completions", true, relayconstant.RelayModeChatCompletions},
		{"/v1/v1/messages", "/v1/messages", true, relayconstant.RelayModeUnknown},
		{"/v1/v1/responses", "/v1/responses", true, relayconstant.RelayModeResponses},
		{"/v1/chat/completions", "/v1/chat/completions", false, relayconstant.RelayModeChatCompletions},
		{"/v1/responses", "/v1/responses", false, relayconstant.RelayModeResponses},
	}
	for _, tc := range cases {
		got, ok := normalizeCompatRelayPath(tc.in)
		assert.Equal(t, tc.want, got, tc.in)
		assert.Equal(t, tc.changed, ok, tc.in)
		assert.Equal(t, tc.wantMode, relayconstant.Path2RelayMode(got), tc.in)
	}
}

func TestCompatRelayRoutesRegisterWithoutConflictAndMatchAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	require.NotPanics(t, func() {
		SetRelayRouter(engine)
		SetTaskPluginProtocolRouter(engine)
	})

	// Unauthenticated requests should hit TokenAuth (401), never 404 Not Found.
	for _, reqSpec := range []struct {
		method string
		path   string
	}{
		{http.MethodPost, "/v1/responses/chat/completions"},
		{http.MethodPost, "/v1/messages/chat/completions"},
		{http.MethodPost, "/v1/v1/chat/completions"},
		{http.MethodPost, "/v1/v1/messages"},
		{http.MethodPost, "/v1/v1/responses"},
		{http.MethodGet, "/v1/v1/models"},
	} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(reqSpec.method, reqSpec.path, nil)
		engine.ServeHTTP(w, req)
		assert.Equal(t, http.StatusUnauthorized, w.Code, "%s %s should route through relay auth, not 404", reqSpec.method, reqSpec.path)
	}
}
