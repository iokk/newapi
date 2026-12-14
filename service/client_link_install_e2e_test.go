//go:build darwin || linux

package service

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/setting/console_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestClientLinkInstallScriptsSyntaxAndEndToEndSelfHeal(t *testing.T) {
	if _, err := exec.LookPath("curl"); err != nil {
		t.Skip("curl not installed")
	}
	if _, err := exec.LookPath("python3"); err != nil {
		t.Skip("python3 not installed")
	}

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/c/u-test/code":
			_, _ = w.Write([]byte("k-dl-1"))
		case r.URL.Path == "/k/k-dl-1/models.json":
			_ = json.NewEncoder(w).Encode([]map[string]any{
				{"id": "gpt-6.2-sol", "api": "openai-responses", "url": srv.URL + "/v1", "apiKey": "sk-test-wb", "useCustomProtocol": true},
				{"id": "claude-opus-5-5", "url": srv.URL + "/v1/chat/completions", "apiKey": "sk-test-wb"},
				{"id": "deepseek-v4.1-flash", "url": srv.URL + "/v1/chat/completions", "apiKey": "sk-test-wb"},
			})
		case r.URL.Path == "/k/k-dl-1/claude-code.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"api_key": "sk-test-claude", "base_url": srv.URL,
				"default_model": "claude-opus-5-5", "opus_model": "claude-opus-5-5",
				"sonnet_model": "claude-sonnet-5-5", "haiku_model": "claude-haiku-5-5",
			})
		case r.URL.Path == "/k/k-dl-1/codex.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"api_key": "sk-test-codex", "base_url": srv.URL + "/v1",
				"default_model": "gpt-6.2-sol",
			})
		case r.URL.Path == "/k/k-dl-1/dsh.json":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"key_env": "BOZZII_API_KEY",
				"api_key": "sk-test-dsh",
				"providers_yaml": "providers:\n  bozzii-claude:\n    api: anthropic-messages\n    baseUrl: " + srv.URL + "\n    models:\n      - id: \"claude-opus-5-5\"\n  bozzii-gpt:\n    api: openai-responses\n    baseUrl: " + srv.URL + "/v1\n    models:\n      - id: \"gpt-6.2-sol\"\n",
			})
		case r.URL.Path == "/v1/models" || r.URL.Path == "/v1/chat/completions" || r.URL.Path == "/v1/responses" || r.URL.Path == "/v1/messages":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)

	prevAddr := system_setting.ServerAddress
	prevConsole := *console_setting.GetConsoleSetting()
	system_setting.ServerAddress = srv.URL
	*console_setting.GetConsoleSetting() = console_setting.ConsoleSetting{ApiInfoEnabled: false}
	t.Cleanup(func() {
		system_setting.ServerAddress = prevAddr
		*console_setting.GetConsoleSetting() = prevConsole
	})

	runScript := func(t *testing.T, target, fakeHome string) string {
		t.Helper()
		script, err := ClientLinkInstallScript(target, srv.URL, "u-test")
		require.NoError(t, err)
		scriptPath := filepath.Join(t.TempDir(), target+".sh")
		require.NoError(t, os.WriteFile(scriptPath, []byte(script), 0o700))

		// Verify POSIX sh syntax first.
		syn := exec.Command("sh", "-n", scriptPath)
		synOut, err := syn.CombinedOutput()
		require.NoError(t, err, "sh -n failed for %s: %s", target, string(synOut))

		cmd := exec.Command("sh", scriptPath)
		cmd.Env = append(os.Environ(), "HOME="+fakeHome)
		out, err := cmd.CombinedOutput()
		require.NoError(t, err, "script %s failed: %s", target, string(out))
		// Keys must NEVER appear in terminal output.
		assert.NotContains(t, string(out), "sk-test-")
		// No leftover .newapi-* temp files in fakeHome.
		matches, _ := filepath.Glob(filepath.Join(fakeHome, ".newapi-*"))
		assert.Empty(t, matches, "temp files leaked for %s: %v", target, matches)
		return string(out)
	}

	t.Run("workbuddy replaces only owned-domain entries and preserves third-party models even with same ID", func(t *testing.T) {
		home := t.TempDir()
		wbDir := filepath.Join(home, ".workbuddy")
		require.NoError(t, os.MkdirAll(wbDir, 0o755))
		// 1. Owned-domain stale entry (srv.URL) -> MUST be replaced & cleaned
		// 2. Third-party entry with SAME ID ("gpt-6.2-sol") on another domain -> MUST stay untouched
		// 3. Local Ollama entry -> MUST stay untouched
		oldModels := `[
			{"id":"gpt-6.2-sol","url":"` + srv.URL + `/v1/responses","apiKey":"old-site-key","useCustomProtocol":true},
			{"id":"gpt-6.2-sol","url":"https://other-relay.example/v1/chat/completions","apiKey":"user-custom-key"},
			{"id":"my-ollama","url":"http://127.0.0.1:11434/v1/chat/completions","apiKey":"local"}
		]`
		require.NoError(t, os.WriteFile(filepath.Join(wbDir, "models.json"), []byte(oldModels), 0o644))

		out := runScript(t, "workbuddy", home)
		assert.Contains(t, out, "✅ [1/3]")
		assert.Contains(t, out, "✅ [2/3]")
		assert.Contains(t, out, "✅ [3/3]")

		raw, err := os.ReadFile(filepath.Join(wbDir, "models.json"))
		require.NoError(t, err)
		var models []map[string]any
		require.NoError(t, json.Unmarshal(raw, &models))

		// Verify owned-domain entry was replaced & cleaned, and third-party entries (including same-ID) survived intact.
		var ownedGpt, thirdPartyGpt, ollamaEntry map[string]any
		ownedGptCount := 0
		for _, m := range models {
			id, _ := m["id"].(string)
			u, _ := m["url"].(string)
			if id == "gpt-6.2-sol" && strings.HasPrefix(u, srv.URL) {
				ownedGpt = m
				ownedGptCount++
			}
			if id == "gpt-6.2-sol" && strings.Contains(u, "other-relay.example") {
				thirdPartyGpt = m
			}
			if id == "my-ollama" {
				ollamaEntry = m
			}
		}
		require.NotNil(t, ownedGpt)
		assert.Equal(t, 1, ownedGptCount, "stale owned-domain entry must be replaced without duplicates")
		assert.Equal(t, srv.URL+"/v1", ownedGpt["url"])
		assert.Equal(t, "openai-responses", ownedGpt["api"])
		assert.Nil(t, ownedGpt["useCustomProtocol"], "dirty flag must be stripped")
		require.NotNil(t, thirdPartyGpt, "third-party provider with same model ID must stay untouched")
		assert.Equal(t, "user-custom-key", thirdPartyGpt["apiKey"])
		require.NotNil(t, ollamaEntry, "local ollama provider must stay intact")

		// Re-running installer must be 100% idempotent (same total count, zero duplicate owned entries).
		runScript(t, "workbuddy", home)
		raw2, err := os.ReadFile(filepath.Join(wbDir, "models.json"))
		require.NoError(t, err)
		var models2 []map[string]any
		require.NoError(t, json.Unmarshal(raw2, &models2))
		assert.Len(t, models2, len(models), "re-running installer must be idempotent")

		backups, _ := filepath.Glob(filepath.Join(wbDir, "models.json.backup-*"))
		assert.NotEmpty(t, backups, "backup must be created")
	})

	t.Run("claude merges settings.json and strips conflicting ANTHROPIC_API_KEY", func(t *testing.T) {
		home := t.TempDir()
		cDir := filepath.Join(home, ".claude")
		require.NoError(t, os.MkdirAll(cDir, 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(cDir, "settings.json"), []byte(`{"permissions":{"allow":["Read"]},"env":{"ANTHROPIC_API_KEY":"stale","FOO":"bar"}}`), 0o600))

		out := runScript(t, "claude", home)
		assert.Contains(t, out, "✅ [1/1]")

		raw, err := os.ReadFile(filepath.Join(cDir, "settings.json"))
		require.NoError(t, err)
		var cfg map[string]any
		require.NoError(t, json.Unmarshal(raw, &cfg))
		assert.NotNil(t, cfg["permissions"])
		env := cfg["env"].(map[string]any)
		assert.Nil(t, env["ANTHROPIC_API_KEY"])
		assert.Equal(t, "bar", env["FOO"])
		assert.Equal(t, srv.URL, env["ANTHROPIC_BASE_URL"])
		assert.Equal(t, "sk-test-claude", env["ANTHROPIC_AUTH_TOKEN"])
		assert.Equal(t, "claude-opus-5-5", env["ANTHROPIC_MODEL"])
	})

	t.Run("codex merges config.toml and preserves other providers", func(t *testing.T) {
		home := t.TempDir()
		cDir := filepath.Join(home, ".codex")
		require.NoError(t, os.MkdirAll(cDir, 0o755))
		oldToml := "model_provider = \"old\"\nmodel = \"old-model\"\n\n[model_providers.other]\nname = \"Other\"\nbase_url = \"https://other.example/v1\"\n"
		require.NoError(t, os.WriteFile(filepath.Join(cDir, "config.toml"), []byte(oldToml), 0o600))

		out := runScript(t, "codex", home)
		assert.Contains(t, out, "✅ [1/1]")

		raw, err := os.ReadFile(filepath.Join(cDir, "config.toml"))
		require.NoError(t, err)
		text := string(raw)
		assert.Contains(t, text, `model_provider = "bozzii"`)
		assert.Contains(t, text, `model = "gpt-6.2-sol"`)
		assert.Contains(t, text, `[model_providers.bozzii]`)
		assert.Contains(t, text, `wire_api = "responses"`)
		assert.Contains(t, text, `[model_providers.other]`)
	})

	t.Run("dsh merges credentials and cordis.patch.yml preserving other providers", func(t *testing.T) {
		home := t.TempDir()
		profDir := filepath.Join(home, ".dsh", "profiles", "desktop")
		require.NoError(t, os.MkdirAll(profDir, 0o755))
		require.NoError(t, os.WriteFile(filepath.Join(home, ".dsh", ".credentials.yaml"), []byte("version: 1\nrefs:\n  OTHER_KEY: \"keep\"\n"), 0o600))
		oldPatch := "- id: llm-pi-ai\n  name: \"@deepseek-ai/dsh-llm-pi-ai\"\n  config:\n    providers:\n      other-vendor:\n        api: openai-completions\n        models:\n          - id: \"other-1\"\n      bozzii-claude:\n        api: anthropic-messages\n        models:\n          - id: \"stale\"\n"
		require.NoError(t, os.WriteFile(filepath.Join(profDir, "cordis.patch.yml"), []byte(oldPatch), 0o644))

		out := runScript(t, "dsh", home)
		assert.Contains(t, out, "✅ [1/1]")

		cred, err := os.ReadFile(filepath.Join(home, ".dsh", ".credentials.yaml"))
		require.NoError(t, err)
		assert.Contains(t, string(cred), `OTHER_KEY: "keep"`)
		assert.Contains(t, string(cred), `BOZZII_API_KEY: "sk-test-dsh"`)

		patch, err := os.ReadFile(filepath.Join(profDir, "cordis.patch.yml"))
		require.NoError(t, err)
		pText := string(patch)
		assert.Contains(t, pText, "other-vendor:")
		assert.Contains(t, pText, "bozzii-claude:")
		assert.Contains(t, pText, "bozzii-gpt:")
		assert.NotContains(t, pText, `"stale"`)
	})
}
