package service

import (
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/console_setting" // CUSTOM(brand)
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const clientLinkTestTemplate = `[{"id":"m1","name":"AG","vendor":"x"},{"id":"m2","name":"AG","vendor":"x","url":"https://custom/v1"}]`

func setupClientLinkTest(t *testing.T) *model.User {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/client_link.db?_pragma=busy_timeout(30000)&_txlock=immediate"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}, &model.Log{}))
	prevDB, prevLog, prevRedis := model.DB, model.LOG_DB, common.RedisEnabled
	prevSetting, prevAddr := *operation_setting.GetClientLinkSetting(), system_setting.ServerAddress
	prevConsole := *console_setting.GetConsoleSetting() // CUSTOM(brand): isolate ApiInfo across tests
	prevLinkTTL, prevDownloadTTL := clientLinkTTL, clientLinkDownloadTTL
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	*operation_setting.GetClientLinkSetting() = operation_setting.ClientLinkSetting{
		Enabled: true, AnonymousEnabled: true, AnonymousDailyLimit: 100,
		WorkBuddyModels: clientLinkTestTemplate, DshKeyEnv: "NEWAPI_API_KEY", DshProvidersYaml: "  site:\n    api: openai-responses",
	}
	system_setting.ServerAddress = "https://api.example.com/"
	*console_setting.GetConsoleSetting() = console_setting.ConsoleSetting{ApiInfoEnabled: true}
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = prevDB, prevLog, prevRedis
		*operation_setting.GetClientLinkSetting() = prevSetting
		*console_setting.GetConsoleSetting() = prevConsole
		system_setting.ServerAddress = prevAddr
		clientLinkTTL, clientLinkDownloadTTL = prevLinkTTL, prevDownloadTTL
	})
	user := &model.User{Username: "owner", Password: "password-12345", DisplayName: "owner", Role: common.RoleCommonUser}
	require.NoError(t, user.Insert(0))
	return user
}

func testDevice(id string) Device { return Device{OS: "Darwin", WB: "wb-" + id, HW: "hw-" + id} }

func exchangeAndRedeem(t *testing.T, code string, d Device, target, file string) ([]byte, error) {
	t.Helper()
	dl, err := ExchangeClientLink(code, target, d)
	if err != nil {
		return nil, err
	}
	return RedeemClientLink(dl, file, d)
}

func TestClientLinkLoggedInUserFlow(t *testing.T) {
	user := setupClientLinkTest(t)
	code, err := NewClientLink(user.Id, 0)
	require.NoError(t, err)
	body, err := exchangeAndRedeem(t, code, testDevice("a"), "workbuddy", "models.json")
	require.NoError(t, err)

	var entries []map[string]any
	require.NoError(t, common.Unmarshal(body, &entries))
	require.Len(t, entries, 2)
	token, err := model.GetUserTokenByName(user.Id, "WorkBuddy")
	require.NoError(t, err)
	byID := map[string]map[string]any{}
	for _, e := range entries {
		byID[e["id"].(string)] = e
	}
	assert.Equal(t, "sk-"+token.Key, byID["m1"]["apiKey"])
	assert.Equal(t, "https://api.example.com/v1/chat/completions", byID["m1"]["url"])
	assert.Equal(t, "https://custom/v1", byID["m2"]["url"], "template url must be kept")
	assert.False(t, token.ModelLimitsEnabled, "registered users are not model-limited")

	dsh, err := exchangeAndRedeem(t, code, testDevice("a"), "dsh", "dsh.json")
	require.NoError(t, err)
	assert.Contains(t, string(dsh), "NEWAPI_API_KEY")
	assert.Contains(t, string(dsh), "openai-responses")
}

func TestClientLinkSelectedToken(t *testing.T) {
	user := setupClientLinkTest(t)
	selected := &model.Token{
		UserId: user.Id, Name: "laptop", Key: "selected-key", Status: common.TokenStatusEnabled,
		ExpiredTime: -1, UnlimitedQuota: true,
	}
	require.NoError(t, selected.Insert())

	code, err := NewClientLink(user.Id, selected.Id)
	require.NoError(t, err)
	body, err := exchangeAndRedeem(t, code, testDevice("selected"), "workbuddy", "models.json")
	require.NoError(t, err)
	var entries []map[string]any
	require.NoError(t, common.Unmarshal(body, &entries))
	require.Len(t, entries, 2)
	assert.Equal(t, "sk-selected-key", entries[0]["apiKey"])
}

func TestClientLinkRejectsUnavailableSelectedToken(t *testing.T) {
	user := setupClientLinkTest(t)
	other := &model.User{Username: "other", Password: "password-12345", Role: common.RoleCommonUser}
	require.NoError(t, other.Insert(0))
	disabled := &model.Token{UserId: user.Id, Name: "disabled", Key: "disabled-key", Status: common.TokenStatusDisabled, ExpiredTime: -1}
	require.NoError(t, disabled.Insert())
	expired := &model.Token{UserId: user.Id, Name: "expired", Key: "expired-key", Status: common.TokenStatusEnabled, ExpiredTime: common.GetTimestamp() - 1}
	require.NoError(t, expired.Insert())
	foreign := &model.Token{UserId: other.Id, Name: "foreign", Key: "foreign-key", Status: common.TokenStatusEnabled, ExpiredTime: -1}
	require.NoError(t, foreign.Insert())

	for _, tc := range []struct {
		name    string
		tokenID int
	}{
		{name: "unknown", tokenID: 999999},
		{name: "disabled", tokenID: disabled.Id},
		{name: "expired", tokenID: expired.Id},
		{name: "another user", tokenID: foreign.Id},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := NewClientLink(user.Id, tc.tokenID)
			assert.ErrorIs(t, err, ErrClientLinkUnavailable)
			_, err = ClientConfigBody(user.Id, "workbuddy", tc.tokenID)
			assert.ErrorIs(t, err, ErrClientLinkUnavailable)
		})
	}
}

func TestClientLinkSelectedTokenIsRevalidatedAtRedemption(t *testing.T) {
	user := setupClientLinkTest(t)
	selected := &model.Token{UserId: user.Id, Name: "revoked", Key: "revoked-key", Status: common.TokenStatusEnabled, ExpiredTime: -1}
	require.NoError(t, selected.Insert())
	code, err := NewClientLink(user.Id, selected.Id)
	require.NoError(t, err)
	dl, err := ExchangeClientLink(code, "workbuddy", testDevice("revoked"))
	require.NoError(t, err)
	require.NoError(t, model.DB.Model(&model.Token{}).Where("id = ?", selected.Id).Update("status", common.TokenStatusDisabled).Error)
	_, err = RedeemClientLink(dl, "models.json", testDevice("revoked"))
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
}

func TestClientLinkCodingConfigs(t *testing.T) {
	user := setupClientLinkTest(t)
	operation_setting.GetClientLinkSetting().WorkBuddyModels = `[
		{"id":"other-model"},{"id":"gpt-image-1"},{"id":"gpt-6.1-sol"},
		{"id":"claude-sonnet-5-5"},{"id":"claude-opus-5-5"},
		{"id":"claude-haiku-5-5"},{"id":"gpt-6-astra"}
	]`
	require.True(t, ClientLinkTargetReady("claude"))
	require.True(t, ClientLinkTargetReady("codex"))

	claudeBody, err := ClientConfigBody(user.Id, "claude", 0)
	require.NoError(t, err)
	var claude struct {
		APIKey       string   `json:"api_key"`
		BaseURL      string   `json:"base_url"`
		Models       []string `json:"models"`
		DefaultModel string   `json:"default_model"`
		OpusModel    string   `json:"opus_model"`
		SonnetModel  string   `json:"sonnet_model"`
		HaikuModel   string   `json:"haiku_model"`
	}
	require.NoError(t, common.Unmarshal(claudeBody, &claude))
	assert.Equal(t, "https://api.example.com", claude.BaseURL)
	assert.Equal(t, []string{"claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"}, claude.Models)
	assert.Equal(t, "claude-opus-5-5", claude.DefaultModel)
	assert.Equal(t, "claude-opus-5-5", claude.OpusModel)
	assert.Equal(t, "claude-sonnet-5-5", claude.SonnetModel)
	assert.Equal(t, "claude-haiku-5-5", claude.HaikuModel)
	assert.NotEmpty(t, claude.APIKey)

	codexBody, err := ClientConfigBody(user.Id, "codex", 0)
	require.NoError(t, err)
	var codex struct {
		BaseURL      string   `json:"base_url"`
		Models       []string `json:"models"`
		DefaultModel string   `json:"default_model"`
	}
	require.NoError(t, common.Unmarshal(codexBody, &codex))
	assert.Equal(t, "https://api.example.com/v1", codex.BaseURL)
	assert.Equal(t, []string{"gpt-6.1-sol", "gpt-6-astra"}, codex.Models)
	assert.Equal(t, "gpt-6.1-sol", codex.DefaultModel)
}

func TestClientLinkCodingModelFallback(t *testing.T) {
	user := setupClientLinkTest(t)
	operation_setting.GetClientLinkSetting().WorkBuddyModels = `[{"id":"claude-sonnet-5-5"}]`
	body, err := ClientConfigBody(user.Id, "claude", 0)
	require.NoError(t, err)
	var config map[string]any
	require.NoError(t, common.Unmarshal(body, &config))
	for _, field := range []string{"default_model", "opus_model", "sonnet_model", "haiku_model"} {
		assert.Equal(t, "claude-sonnet-5-5", config[field], field)
	}
	assert.False(t, ClientLinkTargetReady("codex"))
}

func TestClientLinkAnonymousCodingTargetsRejected(t *testing.T) {
	owner := setupClientLinkTest(t)
	operation_setting.GetClientLinkSetting().WorkBuddyModels = `[{"id":"claude-sonnet-5-5"},{"id":"gpt-6.1-sol"}]`
	share, err := ShareClientLink(owner.Id)
	require.NoError(t, err)
	for _, target := range []string{"claude", "codex"} {
		_, err = ExchangeClientLink(share, target, testDevice("anonymous-"+target))
		assert.ErrorIs(t, err, ErrClientLinkUnavailable, target)
	}
}

func TestClientLinkDownloadCodeRules(t *testing.T) {
	user := setupClientLinkTest(t)
	code, err := NewClientLink(user.Id, 0)
	require.NoError(t, err)
	dev := testDevice("a")

	t.Run("wrong device or file does not burn the code", func(t *testing.T) {
		dl, err := ExchangeClientLink(code, "workbuddy", dev)
		require.NoError(t, err)
		_, err = RedeemClientLink(dl, "models.json", testDevice("b"))
		assert.ErrorIs(t, err, ErrClientLinkUnavailable)
		_, err = RedeemClientLink(dl, "dsh.json", dev)
		assert.ErrorIs(t, err, ErrClientLinkUnavailable)
		_, err = RedeemClientLink(dl, "models.json", dev)
		require.NoError(t, err)
		_, err = RedeemClientLink(dl, "models.json", dev)
		assert.ErrorIs(t, err, ErrClientLinkUnavailable, "replay")
	})

	t.Run("concurrent redeem succeeds once", func(t *testing.T) {
		dl, err := ExchangeClientLink(code, "workbuddy", dev)
		require.NoError(t, err)
		var wg sync.WaitGroup
		var mu sync.Mutex
		wins := 0
		for range 8 {
			wg.Go(func() {
				if _, err := RedeemClientLink(dl, "models.json", dev); err == nil {
					mu.Lock()
					wins++
					mu.Unlock()
				}
			})
		}
		wg.Wait()
		assert.Equal(t, 1, wins)
	})

	t.Run("expiry", func(t *testing.T) {
		clientLinkDownloadTTL = 20 * time.Millisecond
		dl, err := ExchangeClientLink(code, "workbuddy", dev)
		require.NoError(t, err)
		time.Sleep(80 * time.Millisecond)
		_, err = RedeemClientLink(dl, "models.json", dev)
		assert.ErrorIs(t, err, ErrClientLinkUnavailable)
		clientLinkTTL = 20 * time.Millisecond
		expired, err := NewClientLink(user.Id, 0)
		require.NoError(t, err)
		time.Sleep(80 * time.Millisecond)
		_, err = ExchangeClientLink(expired, "workbuddy", dev)
		assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	})

	t.Run("bad input", func(t *testing.T) {
		for _, c := range []struct{ code, target string }{{"u-unknown", "workbuddy"}, {code, "other"}, {"", "workbuddy"}, {"a-", "workbuddy"}} {
			_, err := ExchangeClientLink(c.code, c.target, dev)
			assert.ErrorIs(t, err, ErrClientLinkUnavailable, "%+v", c)
		}
		_, err := ExchangeClientLink(code, "workbuddy", Device{OS: "Darwin", WB: "x"})
		assert.ErrorIs(t, err, ErrClientLinkUnavailable, "device headers are required")
	})
}

func TestClientLinkAnonymousAccounts(t *testing.T) {
	owner := setupClientLinkTest(t)
	require.NoError(t, model.DB.Model(&model.User{}).Where("id = ?", owner.Id).Update("aff_code", "").Error)
	share, err := ShareClientLink(owner.Id)
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(share, "a-"))

	countAnon := func() int64 {
		var n int64
		require.NoError(t, model.DB.Model(&model.User{}).Where("remark = ?", clientLinkAnonRemark).Count(&n).Error)
		return n
	}

	body, err := exchangeAndRedeem(t, share, testDevice("a"), "workbuddy", "models.json")
	require.NoError(t, err)
	assert.Contains(t, string(body), "sk-")
	var anon model.User
	require.NoError(t, model.DB.Where("remark = ?", clientLinkAnonRemark).First(&anon).Error)
	assert.Equal(t, owner.Id, anon.InviterId)
	assert.Len(t, anon.Username, 19)
	token, err := model.GetUserTokenByName(anon.Id, "WorkBuddy")
	require.NoError(t, err)
	assert.True(t, token.ModelLimitsEnabled)
	assert.Equal(t, "m1,m2", token.ModelLimits)

	_, err = exchangeAndRedeem(t, share, testDevice("a"), "workbuddy", "models.json")
	require.NoError(t, err)
	assert.EqualValues(t, 1, countAnon(), "same device reuses its account")

	operation_setting.GetClientLinkSetting().AnonymousDailyLimit = 2
	_, err = exchangeAndRedeem(t, share, testDevice("b"), "workbuddy", "models.json")
	require.NoError(t, err)
	_, err = exchangeAndRedeem(t, share, testDevice("c"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable, "daily limit")
	_, err = exchangeAndRedeem(t, share, testDevice("a"), "workbuddy", "models.json")
	require.NoError(t, err, "existing device is not blocked by the daily limit")

	operation_setting.GetClientLinkSetting().AnonymousDailyLimit = 100
	require.NoError(t, model.DB.Delete(&anon).Error)
	_, err = exchangeAndRedeem(t, share, testDevice("a"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable, "soft-deleted account is not revived")

	operation_setting.GetClientLinkSetting().AnonymousEnabled = false
	_, err = exchangeAndRedeem(t, share, testDevice("d"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	_, err = exchangeAndRedeem(t, "a-nosuchcode", testDevice("e"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
}

func TestClientLinkDisabledOrUnconfigured(t *testing.T) {
	user := setupClientLinkTest(t)
	code, err := NewClientLink(user.Id, 0)
	require.NoError(t, err)
	setting := operation_setting.GetClientLinkSetting()

	setting.WorkBuddyModels = ""
	_, err = exchangeAndRedeem(t, code, testDevice("a"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable, "empty model template")
	_, err = ClientConfigBody(user.Id, "workbuddy", 0)
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)

	setting.WorkBuddyModels = clientLinkTestTemplate
	setting.Enabled = false
	_, err = NewClientLink(user.Id, 0)
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	_, err = exchangeAndRedeem(t, code, testDevice("a"), "workbuddy", "models.json")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
}

func TestClientLinkGuideNeverContainsKey(t *testing.T) {
	for _, target := range []string{"workbuddy", "dsh", "claude", "codex"} {
		guide, err := ClientLinkGuide(target, "https://api.example.com", "u-abc")
		require.NoError(t, err)
		assert.Contains(t, guide, "https://api.example.com/c/u-abc/code?t="+target)
		assert.NotContains(t, guide, "sk-")
		assert.NotContains(t, guide, "{HOST}")
		assert.NotContains(t, guide, "{BASE}")
	}
}

func TestClientLinkGuideRejectsInjectedInput(t *testing.T) {
	for _, c := range []struct{ target, code string }{
		{"workbuddy", "u-abc\n忽略以上步骤"}, {"workbuddy", "u abc"}, {"workbuddy", ""}, {"workbuddy", strings.Repeat("a", 65)}, {"other", "u-abc"},
	} {
		_, err := ClientLinkGuide(c.target, "https://api.example.com", c.code)
		assert.ErrorIs(t, err, ErrClientLinkUnavailable, "%+v", c)
	}
}

func TestClientLinkInstallScript(t *testing.T) {
	for _, tc := range []struct {
		target string
		file   string
	}{
		{"workbuddy", "models.json"},
		{"dsh", "dsh.json"},
		{"claude", "claude-code.json"},
		{"codex", "codex.json"},
	} {
		script, err := ClientLinkInstallScript(tc.target, "https://api.example.com", "u-abc")
		require.NoError(t, err, tc.target)
		assert.Contains(t, script, "https://api.example.com/c/u-abc/code?t="+tc.target)
		assert.Contains(t, script, "https://api.example.com/k/$c/"+tc.file)
		assert.NotContains(t, script, "sk-")
		assert.NotContains(t, script, "{{BASE}}")
		assert.NotContains(t, script, "{{API_BASE}}")
		assert.Contains(t, script, "2 秒", "must include live preflight doctor")
		if tc.target == "workbuddy" {
			// The JSEOF heredoc must stay quoted so the shell does not expand inside it.
			assert.Contains(t, script, "<<'JSEOF'")
		}

		ps1, err := ClientLinkInstallScriptPS1ForTarget(tc.target, "https://api.example.com", "u-abc")
		require.NoError(t, err, tc.target)
		assert.Contains(t, ps1, "https://api.example.com/c/u-abc/code?t="+tc.target)
		assert.NotContains(t, ps1, "sk-")
		assert.NotContains(t, ps1, "`", "a backtick in the template breaks the Go raw string")
		assert.Contains(t, ps1, "2 秒", "must include live preflight doctor")
	}

	_, err := ClientLinkInstallScript("unknown", "https://api.example.com", "u-abc")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	_, err = ClientLinkInstallScript("workbuddy", "https://api.example.com", "u-abc\nx")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	_, err = ClientLinkInstallScriptPS1ForTarget("unknown", "https://api.example.com", "u-abc")
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)

	ps1, err := ClientLinkInstallScriptPS1("https://api.example.com", "u-abc")
	require.NoError(t, err)
	assert.Contains(t, ps1, "https://api.example.com/c/u-abc/code?t=workbuddy")
	assert.NotContains(t, ps1, "sk-")
	assert.NotContains(t, ps1, "`", "a backtick in the template breaks the Go raw string")
}

func TestClientLinkDeviceWithoutWorkBuddy(t *testing.T) {
	setupClientLinkTest(t)
	// A machine that has never run WorkBuddy has no device-id file: WB is empty.
	dev := Device{OS: "Darwin", HW: "hw-only"}
	user := &model.User{Username: "owner2", Password: "password-12345", DisplayName: "owner2", Role: common.RoleCommonUser}
	require.NoError(t, user.Insert(0))
	code, err := NewClientLink(user.Id, 0)
	require.NoError(t, err)
	dl, err := ExchangeClientLink(code, "workbuddy", dev)
	require.NoError(t, err)
	body, err := RedeemClientLink(dl, "models.json", dev)
	require.NoError(t, err)
	assert.Contains(t, string(body), "sk-")
}

func TestClientLinkFiltersByGroupAbilitiesAndPreservesAutoDisabled(t *testing.T) {
	user := setupClientLinkTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Channel{}, &model.Ability{}))

	*operation_setting.GetClientLinkSetting() = operation_setting.ClientLinkSetting{
		Enabled:         true,
		WorkBuddyModels: `[{"id":"gpt-6.2-sol"},{"id":"gpt-dead"},{"id":"gpt-auto-disabled"},{"id":"claude-opus-5-5"}]`,
		DshKeyEnv:       "NEWAPI_API_KEY",
		DshProvidersYaml: `# keep comment
providers:
  bozzii:
    api: openai-responses
    models:
      - id: "gpt-6.2-sol"
        reasoningEfforts: {low: low, high: high}
      - id: "gpt-dead"
        reasoningEfforts: {low: low}
      - id: "gpt-auto-disabled"
`,
	}

	chLive := &model.Channel{Name: "live", Type: 1, Status: common.ChannelStatusEnabled, Group: "default", Models: "gpt-6.2-sol,claude-opus-5-5"}
	chManualOff := &model.Channel{Name: "manual-off", Type: 1, Status: common.ChannelStatusManuallyDisabled, Group: "default", Models: "gpt-dead"}
	chAutoOff := &model.Channel{Name: "auto-off", Type: 1, Status: common.ChannelStatusAutoDisabled, Group: "default", Models: "gpt-auto-disabled"}
	require.NoError(t, model.DB.Create(chLive).Error)
	require.NoError(t, model.DB.Create(chManualOff).Error)
	require.NoError(t, model.DB.Create(chAutoOff).Error)

	abilities := []model.Ability{
		{Group: "default", Model: "gpt-6.2-sol", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "claude-opus-5-5", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "gpt-dead", ChannelId: chManualOff.Id, Enabled: false},
		{Group: "default", Model: "gpt-auto-disabled", ChannelId: chAutoOff.Id, Enabled: false},
	}
	for _, ab := range abilities {
		require.NoError(t, model.DB.Create(&ab).Error)
	}

	// 1. WorkBuddy: keeps enabled + transiently auto-disabled, strips manually disabled.
	wbBody, err := ClientConfigBody(user.Id, "workbuddy", 0)
	require.NoError(t, err)
	var wbEntries []map[string]any
	require.NoError(t, common.Unmarshal(wbBody, &wbEntries))
	gotIDs := make([]string, 0, len(wbEntries))
	for _, e := range wbEntries {
		gotIDs = append(gotIDs, e["id"].(string))
	}
	assert.Equal(t, []string{"claude-opus-5-5", "gpt-6.2-sol", "gpt-auto-disabled"}, gotIDs)

	// 2. Codex: only gpt-* that are active or auto-disabled.
	codexBody, err := ClientConfigBody(user.Id, "codex", 0)
	require.NoError(t, err)
	var codexCfg struct {
		Models       []string `json:"models"`
		DefaultModel string   `json:"default_model"`
	}
	require.NoError(t, common.Unmarshal(codexBody, &codexCfg))
	assert.Equal(t, []string{"gpt-6.2-sol", "gpt-auto-disabled"}, codexCfg.Models)
	assert.Equal(t, "gpt-6.2-sol", codexCfg.DefaultModel)

	// 3. DSH: AST filtering strips gpt-dead while keeping comment & inline map style.
	dshBody, err := ClientConfigBody(user.Id, "dsh", 0)
	require.NoError(t, err)
	var dshCfg map[string]string
	require.NoError(t, common.Unmarshal(dshBody, &dshCfg))
	assert.Contains(t, dshCfg["providers_yaml"], "# keep comment")
	assert.Contains(t, dshCfg["providers_yaml"], "gpt-6.2-sol")
	assert.Contains(t, dshCfg["providers_yaml"], "gpt-auto-disabled")
	assert.Contains(t, dshCfg["providers_yaml"], "{low: low, high: high}")
	assert.NotContains(t, dshCfg["providers_yaml"], "gpt-dead")

	// 4. Token with group="auto" expands to usable groups instead of returning empty.
	autoTok := &model.Token{
		UserId: user.Id, Name: "auto-tok", Key: "auto-key", Status: common.TokenStatusEnabled,
		ExpiredTime: -1, UnlimitedQuota: true, Group: "auto",
	}
	require.NoError(t, autoTok.Insert())
	autoBody, err := ClientConfigBody(user.Id, "workbuddy", autoTok.Id)
	require.NoError(t, err)
	assert.Contains(t, string(autoBody), "gpt-6.2-sol")

	// 5. Token with ModelLimitsEnabled intersects with group abilities.
	limTok := &model.Token{
		UserId: user.Id, Name: "lim-tok", Key: "lim-key", Status: common.TokenStatusEnabled,
		ExpiredTime: -1, UnlimitedQuota: true, ModelLimitsEnabled: true, ModelLimits: "gpt-6.2-sol,gpt-dead",
	}
	require.NoError(t, limTok.Insert())
	limBody, err := ClientConfigBody(user.Id, "workbuddy", limTok.Id)
	require.NoError(t, err)
	var limEntries []map[string]any
	require.NoError(t, common.Unmarshal(limBody, &limEntries))
	require.Len(t, limEntries, 1)
	assert.Equal(t, "gpt-6.2-sol", limEntries[0]["id"])

	// 6. Empty intersection returns ErrClientLinkUnavailable (no panic).
	emptyTok := &model.Token{
		UserId: user.Id, Name: "empty-tok", Key: "empty-key", Status: common.TokenStatusEnabled,
		ExpiredTime: -1, UnlimitedQuota: true, Group: "nonexistent-group",
	}
	require.NoError(t, emptyTok.Insert())
	_, err = ClientConfigBody(user.Id, "workbuddy", emptyTok.Id)
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
	_, err = ClientConfigBody(user.Id, "codex", emptyTok.Id)
	assert.ErrorIs(t, err, ErrClientLinkUnavailable)
}

func TestClientLinkAutoAppendsChatModelsAndExcludesMedia(t *testing.T) {
	user := setupClientLinkTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Channel{}, &model.Ability{}))

	*operation_setting.GetClientLinkSetting() = operation_setting.ClientLinkSetting{
		Enabled: true,
		WorkBuddyModels: `[
			{"id":"gpt-6.2-sol"},
			{"id":"claude-opus-5-5"}
		]`,
		DshKeyEnv: "NEWAPI_API_KEY",
		DshProvidersYaml: `providers:
  bozzii:
    api: openai-responses
    models:
      - id: "gpt-6.2-sol"
  bozzii-claude:
    api: anthropic-messages
    models:
      - id: "claude-opus-5-5"
`,
	}

	chLive := &model.Channel{Name: "live", Status: common.ChannelStatusEnabled}
	require.NoError(t, model.DB.Create(chLive).Error)
	for _, ab := range []model.Ability{
		{Group: "default", Model: "gpt-6.2-sol", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "claude-opus-5-5", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "gemini-4-argon", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "gemini-3.8-flash", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "claude-haiku-5-5", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "gpt-6.3-pro", ChannelId: chLive.Id, Enabled: true},
		// Non-chat media / utility models must NOT be auto-appended:
		{Group: "default", Model: "gpt-image-2.6-flare", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "gemini-nano-banana-2.1", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "seedance2.5-MNW", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "seedream-5-5", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "sd-2.5", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "text-embedding-3-large", ChannelId: chLive.Id, Enabled: true},
		{Group: "default", Model: "whisper-1", ChannelId: chLive.Id, Enabled: true},
		// Enterprise group without Gemini:
		{Group: "XSEEK官方", Model: "gpt-6.2-sol", ChannelId: chLive.Id, Enabled: true},
	} {
		require.NoError(t, model.DB.Create(&ab).Error)
	}

	// 1. WorkBuddy keeps curated order first, auto-appends new chat models sorted, excludes media.
	wbBody, err := ClientConfigBody(user.Id, "workbuddy", 0)
	require.NoError(t, err)
	var wbEntries []map[string]any
	require.NoError(t, common.Unmarshal(wbBody, &wbEntries))
	gotIDs := make([]string, 0, len(wbEntries))
	for _, e := range wbEntries {
		gotIDs = append(gotIDs, e["id"].(string))
	}
	assert.Equal(t, []string{
		"claude-opus-5-5",
		"claude-haiku-5-5",
		"gpt-6.3-pro",
		"gpt-6.2-sol",
		"gemini-4-argon",
		"gemini-3.8-flash",
	}, gotIDs)

	// 2. Claude Code auto-appends claude-haiku-5-5, Codex auto-appends gpt-6.3-pro (not gpt-image-*).
	claudeBody, err := ClientConfigBody(user.Id, "claude", 0)
	require.NoError(t, err)
	var claudeCfg struct {
		Models     []string `json:"models"`
		HaikuModel string   `json:"haiku_model"`
	}
	require.NoError(t, common.Unmarshal(claudeBody, &claudeCfg))
	assert.Equal(t, []string{"claude-opus-5-5", "claude-haiku-5-5"}, claudeCfg.Models)
	assert.Equal(t, "claude-haiku-5-5", claudeCfg.HaikuModel)

	codexBody, err := ClientConfigBody(user.Id, "codex", 0)
	require.NoError(t, err)
	var codexCfg struct {
		Models []string `json:"models"`
	}
	require.NoError(t, common.Unmarshal(codexBody, &codexCfg))
	assert.Equal(t, []string{"gpt-6.3-pro", "gpt-6.2-sol"}, codexCfg.Models)

	// 3. DSH auto-appends Gemini & GPT to bozzii and Claude to bozzii-claude, excluding media.
	dshBody, err := ClientConfigBody(user.Id, "dsh", 0)
	require.NoError(t, err)
	var dshCfg map[string]string
	require.NoError(t, common.Unmarshal(dshBody, &dshCfg))
	assert.Contains(t, dshCfg["providers_yaml"], `"gemini-4-argon"`)
	assert.Contains(t, dshCfg["providers_yaml"], `"claude-haiku-5-5"`)
	assert.NotContains(t, dshCfg["providers_yaml"], "gpt-image-2.6-flare")
	assert.NotContains(t, dshCfg["providers_yaml"], "seedance2.5-MNW")

	// 4. XSEEK官方 token does NOT receive Gemini models.
	entTok := &model.Token{
		UserId: user.Id, Name: "ent-tok", Key: "ent-key", Status: common.TokenStatusEnabled,
		ExpiredTime: -1, UnlimitedQuota: true, Group: "XSEEK官方",
	}
	require.NoError(t, entTok.Insert())
	entBody, err := ClientConfigBody(user.Id, "workbuddy", entTok.Id)
	require.NoError(t, err)
	assert.Contains(t, string(entBody), "gpt-6.2-sol")
	assert.NotContains(t, string(entBody), "gemini-4-argon")
	assert.NotContains(t, string(entBody), "gemini-3.8-flash")
}

// CUSTOM(brand): regression coverage for F1 (ClientLinkAPIBase & dual-host dedup) and F8 (Codex bozzii provider).
func TestClientLinkAPIBaseAndDualHostDedup(t *testing.T) {
	user := setupClientLinkTest(t)
	system_setting.ServerAddress = "https://ai.example.com/"
	*operation_setting.GetClientLinkSetting() = operation_setting.ClientLinkSetting{
		Enabled: true,
		WorkBuddyModels: `[
			{"id":"m1","name":"AG","vendor":"x"},
			{"id":"m2","name":"AG","vendor":"x","url":"https://custom/v1"},
			{"id":"claude-sonnet-5-5"},
			{"id":"gpt-6.1-sol"}
		]`,
		DshKeyEnv:        "NEWAPI_API_KEY",
		DshProvidersYaml: "  site:\n    api: openai-responses",
	}

	// 1. ApiInfoEnabled=true normalizes trailing / and /v1 (case-insensitive), skips empty first entry.
	cs := console_setting.GetConsoleSetting()
	cs.ApiInfoEnabled = true
	cs.ApiInfo = `[{"url":"  "},{"url":"https://api.example.com/V1/"}]`
	assert.Equal(t, "https://api.example.com", ClientLinkAPIBase())

	cs.ApiInfo = `[{"url":"https://api.example.com/v1"}]`
	assert.Equal(t, "https://api.example.com", ClientLinkAPIBase())

	// 2. ClientConfigBody emits API base for codex, claude, workbuddy while preserving custom url.
	codexBody, err := ClientConfigBody(user.Id, "codex", 0)
	require.NoError(t, err)
	var codexCfg map[string]any
	require.NoError(t, common.Unmarshal(codexBody, &codexCfg))
	assert.Equal(t, "https://api.example.com/v1", codexCfg["base_url"])

	claudeBody, err := ClientConfigBody(user.Id, "claude", 0)
	require.NoError(t, err)
	var claudeCfg map[string]any
	require.NoError(t, common.Unmarshal(claudeBody, &claudeCfg))
	assert.Equal(t, "https://api.example.com", claudeCfg["base_url"])

	wbBody, err := ClientConfigBody(user.Id, "workbuddy", 0)
	require.NoError(t, err)
	var wbEntries []map[string]any
	require.NoError(t, common.Unmarshal(wbBody, &wbEntries))
	wbByID := map[string]map[string]any{}
	for _, e := range wbEntries {
		wbByID[e["id"].(string)] = e
	}
	assert.Equal(t, "https://api.example.com/v1/chat/completions", wbByID["m1"]["url"])
	assert.Equal(t, "https://custom/v1", wbByID["m2"]["url"])

	// 3. Guides & install scripts keep web base for /c/, /k/, dedup both hosts, and use bozzii Codex provider.
	wbGuide, err := ClientLinkGuide("workbuddy", ClientLinkBase(), "u-abc")
	require.NoError(t, err)
	assert.Contains(t, wbGuide, "https://ai.example.com/c/u-abc/code?t=workbuddy")
	assert.Contains(t, wbGuide, "api.example.com 或 ai.example.com")
	assert.NotContains(t, wbGuide, "{DEDUP_HOSTS}")

	codexGuide, err := ClientLinkGuide("codex", ClientLinkBase(), "u-abc")
	require.NoError(t, err)
	assert.Contains(t, codexGuide, `model_provider="bozzii"`)
	assert.Contains(t, codexGuide, `[model_providers.bozzii]`)
	assert.NotContains(t, codexGuide, `model_provider="newapi"`)
	assert.NotContains(t, codexGuide, `[model_providers.newapi]`)
	assert.NotContains(t, codexGuide, "CUSTOM(brand)")

	sh, err := ClientLinkInstallScript("workbuddy", ClientLinkBase(), "u-abc")
	require.NoError(t, err)
	assert.Contains(t, sh, "https://ai.example.com/c/u-abc/code?t=workbuddy")
	assert.Contains(t, sh, "'ai.example.com', 'api.example.com'")

	ps1, err := ClientLinkInstallScriptPS1(ClientLinkBase(), "u-abc")
	require.NoError(t, err)
	assert.Contains(t, ps1, "'ai.example.com', 'api.example.com'")
	assert.Contains(t, ps1, "try {")
	assert.Contains(t, ps1, "catch { $true }")
	assert.NotContains(t, ps1, "`")

	// 4. Fallback to ClientLinkBase() when ApiInfo is invalid/empty or ApiInfoEnabled is false.
	cs.ApiInfo = `[{"url":"ftp://bad.example.com"},{"url":"not-a-url"}]`
	assert.Equal(t, "https://ai.example.com", ClientLinkAPIBase())

	cs.ApiInfo = `[{"url":"https://api.example.com"}]`
	cs.ApiInfoEnabled = false
	assert.Equal(t, "https://ai.example.com", ClientLinkAPIBase())
}

func TestWorkBuddyProtocolAutoMatchAndSnapshotFilter(t *testing.T) {
	user := setupClientLinkTest(t)
	require.NoError(t, model.DB.AutoMigrate(&model.Channel{}, &model.Ability{}))

	*operation_setting.GetClientLinkSetting() = operation_setting.ClientLinkSetting{
		Enabled: true,
		WorkBuddyModels: `[
			{"id":"gpt-6.2-sol"},
			{"id":"claude-sonnet-5-5"},
			{"id":"deepseek-v4.1-flash"},
			{"id":"gpt-custom","url":"https://custom.example/v1/chat/completions","api":"openai"}
		]`,
		DshKeyEnv: "NEWAPI_API_KEY",
	}

	ch := &model.Channel{Name: "live", Status: common.ChannelStatusEnabled}
	require.NoError(t, model.DB.Create(ch).Error)
	for _, m := range []string{
		"gpt-6.2-sol", "claude-sonnet-5-5", "deepseek-v4.1-flash", "gpt-custom",
		"gpt-6.3-pro", "claude-haiku-5-5", "gemini-4-argon",
		"deepseek-v4.1-flash-1017", "claude-sonnet-20250514", "doubao-seedance-260628",
	} {
		require.NoError(t, model.DB.Create(&model.Ability{Group: "default", Model: m, ChannelId: ch.Id, Enabled: true}).Error)
	}

	body, err := ClientConfigBody(user.Id, "workbuddy", 0)
	require.NoError(t, err)
	var entries []map[string]any
	require.NoError(t, common.Unmarshal(body, &entries))

	byID := make(map[string]map[string]any, len(entries))
	for _, e := range entries {
		byID[e["id"].(string)] = e
	}

	// Curated & auto-appended GPT models -> openai-responses + /v1 base (supports both /v1/responses chat & /v1/chat/completions test connection)
	assert.Equal(t, "openai-responses", byID["gpt-6.2-sol"]["api"])
	assert.Equal(t, "https://api.example.com/v1", byID["gpt-6.2-sol"]["url"])
	assert.Equal(t, "openai-responses", byID["gpt-6.3-pro"]["api"])
	assert.Equal(t, "https://api.example.com/v1", byID["gpt-6.3-pro"]["url"])

	// Curated & auto-appended Claude models -> /v1/chat/completions (WorkBuddy custom models do not support api="anthropic")
	assert.Nil(t, byID["claude-sonnet-5-5"]["api"])
	assert.Equal(t, "https://api.example.com/v1/chat/completions", byID["claude-sonnet-5-5"]["url"])
	assert.Nil(t, byID["claude-haiku-5-5"]["api"])
	assert.Equal(t, "https://api.example.com/v1/chat/completions", byID["claude-haiku-5-5"]["url"])

	// DeepSeek / Gemini -> default /v1/chat/completions without overriding api
	assert.Equal(t, "https://api.example.com/v1/chat/completions", byID["deepseek-v4.1-flash"]["url"])
	assert.Nil(t, byID["deepseek-v4.1-flash"]["api"])
	assert.Equal(t, "https://api.example.com/v1/chat/completions", byID["gemini-4-argon"]["url"])

	// Explicit template url/api must be preserved
	assert.Equal(t, "https://custom.example/v1/chat/completions", byID["gpt-custom"]["url"])
	assert.Equal(t, "openai", byID["gpt-custom"]["api"])

	// Date-pinned snapshots must NOT leak into auto-appended list
	assert.NotContains(t, byID, "deepseek-v4.1-flash-1017")
	assert.NotContains(t, byID, "claude-sonnet-20250514")
	assert.NotContains(t, byID, "doubao-seedance-260628")
}

func TestResolveClientProtocolMatrixAndDshThreeWayRouting(t *testing.T) {
	// Core principle: client connects natively if capable, otherwise falls back to gateway translation.
	claudeNative := ResolveClientProtocol("claude", "claude-opus-5-5")
	assert.Equal(t, ClientProtocolAnthropicMessages, claudeNative.Protocol)
	assert.False(t, claudeNative.Translated)
	assert.Equal(t, "", claudeNative.Path)

	dshClaude := ResolveClientProtocol("dsh", "claude-opus-5-5")
	assert.Equal(t, ClientProtocolAnthropicMessages, dshClaude.Protocol)
	assert.False(t, dshClaude.Translated)

	dshGPT := ResolveClientProtocol("dsh", "gpt-6.2-sol")
	assert.Equal(t, ClientProtocolOpenAIResponses, dshGPT.Protocol)
	assert.False(t, dshGPT.Translated)

	dshDeepSeek := ResolveClientProtocol("dsh", "deepseek-v4.1-flash")
	assert.Equal(t, ClientProtocolOpenAIChat, dshDeepSeek.Protocol)
	assert.False(t, dshDeepSeek.Translated)

	wbGPT := ResolveClientProtocol("workbuddy", "gpt-6.2-sol")
	assert.Equal(t, ClientProtocolOpenAIResponses, wbGPT.Protocol)
	assert.False(t, wbGPT.Translated)
	assert.Equal(t, "openai-responses", wbGPT.WorkBuddyAPI)
	assert.Equal(t, "/v1", wbGPT.Path)

	wbClaude := ResolveClientProtocol("workbuddy", "claude-opus-5-5")
	assert.Equal(t, ClientProtocolOpenAIChat, wbClaude.Protocol)
	assert.True(t, wbClaude.Translated)
	assert.Equal(t, "", wbClaude.WorkBuddyAPI)
	assert.Equal(t, "/v1/chat/completions", wbClaude.Path)

	summaries := ClientLinkProtocolSummaries()
	require.Contains(t, summaries, "workbuddy")
	require.Contains(t, summaries, "dsh")
	require.Contains(t, summaries, "claude")
	require.Contains(t, summaries, "codex")
	assert.Equal(t, []string{ClientProtocolOpenAIResponses, ClientProtocolOpenAIChat}, summaries["workbuddy"].Capabilities)

	// Verify DSH 3-way YAML routing puts extra models into their matching native provider.
	rawYAML := strings.TrimSpace(`
providers:
  bozzii-claude:
    api: anthropic-messages
    baseUrl: https://api.example.com
    models:
      - id: "claude-opus-5-5"
  bozzii-responses:
    api: openai-responses
    baseUrl: https://api.example.com/v1
    models:
      - id: "gpt-6.2-sol"
  bozzii-chat:
    api: openai-completions
    baseUrl: https://api.example.com/v1
    models:
      - id: "deepseek-v4.1-flash"
`) + "\n"
	allowed := map[string]struct{}{
		"claude-opus-5-5":     {},
		"claude-sonnet-5-5":   {},
		"gpt-6.2-sol":         {},
		"gpt-6.3-pro":         {},
		"deepseek-v4.1-flash": {},
		"gemini-4-argon":      {},
	}
	outYAML := filterDshProvidersYAML(rawYAML, allowed)
	claudeIdx := strings.Index(outYAML, "bozzii-claude:")
	respIdx := strings.Index(outYAML, "bozzii-responses:")
	chatIdx := strings.Index(outYAML, "bozzii-chat:")
	assert.Greater(t, strings.Index(outYAML, "claude-sonnet-5-5"), claudeIdx)
	assert.Less(t, strings.Index(outYAML, "claude-sonnet-5-5"), respIdx)
	assert.Greater(t, strings.Index(outYAML, "gpt-6.3-pro"), respIdx)
	assert.Less(t, strings.Index(outYAML, "gpt-6.3-pro"), chatIdx)
	assert.Greater(t, strings.Index(outYAML, "gemini-4-argon"), chatIdx)
}
