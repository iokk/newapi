package service

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/hex"
	"errors"
	"net/url" // CUSTOM(brand): parse ApiInfo gateway URL
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/cachex"
	"github.com/QuantumNous/new-api/setting" // CUSTOM(brand)
	"github.com/QuantumNous/new-api/setting/console_setting" // CUSTOM(brand)
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/samber/hot"
	"gopkg.in/yaml.v3"
	"gorm.io/gorm"
)

const (
	clientLinkAnonRemark  = "client_link:anon"
	clientLinkUserPrefix  = "u-" // 登录用户生成的链接码
	clientLinkSharePrefix = "a-" // 分享码：a- + 分享者的 AffCode
	clientLinkDownloadPre = "k-"
)

var (
	clientLinkTTL         = 30 * time.Minute
	clientLinkDownloadTTL = 10 * time.Minute

	// ErrClientLinkUnavailable is the only error shown to clients, so a caller
	// cannot tell an unknown code from an expired, used or disabled one.
	ErrClientLinkUnavailable = errors.New("client link unavailable")
)

// clientLinkTargets maps a target to the token name and the file it downloads.
var clientLinkTargets = map[string]struct{ tokenName, file string }{
	"workbuddy": {"WorkBuddy", "models.json"},
	"dsh":       {"DSH", "dsh.json"},
	"claude":    {"Claude Code", "claude-code.json"},
	"codex":     {"Codex", "codex.json"},
}

// Device is the client-reported fingerprint. It is a speed bump, not proof:
// anyone can forge it, so abuse limits must not rely on it alone.
type Device struct{ OS, WB, HW string }

// Hash returns the hex sha256 of the device fields, or false if an input is
// oversized or OS/HW are missing. WB stays optional: a machine without
// WorkBuddy installed yet has no device-id file, and HW alone still binds the
// download code to the machine.
func (d Device) Hash() (string, bool) {
	if d.OS == "" || d.HW == "" {
		return "", false
	}
	for _, v := range []string{d.OS, d.WB, d.HW} {
		if len(v) > 128 {
			return "", false
		}
	}
	sum := sha256.Sum256([]byte(d.OS + "\x00" + d.WB + "\x00" + d.HW))
	return hex.EncodeToString(sum[:]), true
}

type clientLinkEntry struct {
	UserID  int    `json:"user_id"`
	Target  string `json:"target,omitempty"`
	Device  string `json:"device,omitempty"`
	TokenID int    `json:"token_id,omitempty"`
}

var (
	clientLinkCacheOnce sync.Once
	clientLinkCache     *cachex.HybridCache[clientLinkEntry]
)

// shortcut: with Redis off the codes live in process memory, so a restart or a
// second instance invalidates them; users just copy the prompt again.
func getClientLinkCache() *cachex.HybridCache[clientLinkEntry] {
	clientLinkCacheOnce.Do(func() {
		clientLinkCache = cachex.NewHybridCache(cachex.HybridCacheConfig[clientLinkEntry]{
			Namespace:    cachex.Namespace("new-api:client_link:v1"),
			Redis:        common.RDB,
			RedisEnabled: func() bool { return common.RedisEnabled && common.RDB != nil },
			RedisCodec:   cachex.JSONCodec[clientLinkEntry]{},
			Memory: func() *hot.HotCache[string, clientLinkEntry] {
				return hot.NewHotCache[string, clientLinkEntry](hot.LRU, 10000).WithTTL(clientLinkTTL).WithJanitor().Build()
			},
		})
	})
	return clientLinkCache
}

// clientLinkKey stores only the hash, so reading the cache does not reveal usable codes.
func clientLinkKey(kind, code string) string {
	sum := sha256.Sum256([]byte(code))
	return kind + hex.EncodeToString(sum[:])
}

func newClientLinkCode(prefix string) (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return prefix + strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(b)), nil
}

// ClientLinkBase is the public site address used in prompts, guides and model URLs.
func ClientLinkBase() string {
	return strings.TrimRight(system_setting.ServerAddress, "/")
}

// CUSTOM(brand): resolve public API gateway base URL from ApiInfo[0] when enabled, falling back to ClientLinkBase().
func ClientLinkAPIBase() string {
	if console_setting.GetConsoleSetting().ApiInfoEnabled {
		for _, item := range console_setting.GetApiInfo() {
			raw, _ := item["url"].(string)
			u := strings.TrimRight(strings.TrimSpace(raw), "/")
			if strings.HasSuffix(strings.ToLower(u), "/v1") {
				u = strings.TrimRight(u[:len(u)-3], "/")
			}
			if parsed, err := url.Parse(u); err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != "" {
				return u
			}
		}
	}
	return ClientLinkBase()
}

// clientLinkModelIDs returns the ids in the WorkBuddy template, or nil if it is missing or invalid.
func clientLinkModelIDs() []string {
	var entries []map[string]any
	if err := common.UnmarshalJsonStr(operation_setting.GetClientLinkSetting().WorkBuddyModels, &entries); err != nil {
		return nil
	}
	ids := make([]string, 0, len(entries))
	for _, e := range entries {
		if id, _ := e["id"].(string); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}

func clientLinkCodingModels(target string) []string {
	prefix := ""
	if target == "claude" {
		prefix = "claude-"
	} else if target == "codex" {
		prefix = "gpt-"
	} else {
		return nil
	}
	ids := clientLinkModelIDs()
	models := make([]string, 0, len(ids))
	for _, id := range ids {
		if strings.HasPrefix(id, prefix) && !(target == "codex" && strings.HasPrefix(id, "gpt-image-")) {
			models = append(models, id)
		}
	}
	return models
}

// ClientLinkTargetReady reports whether the feature is on and the target has its template.
func ClientLinkTargetReady(target string) bool {
	s := operation_setting.GetClientLinkSetting()
	if !s.Enabled {
		return false
	}
	switch target {
	case "workbuddy":
		return len(clientLinkModelIDs()) > 0
	case "dsh":
		return s.DshProvidersYaml != "" && s.DshKeyEnv != ""
	case "claude", "codex":
		return len(clientLinkCodingModels(target)) > 0
	}
	return false
}

// clientLinkSelectedToken returns a usable token owned by the user, or nil for automatic selection.
func clientLinkSelectedToken(userID, tokenID int) (*model.Token, error) {
	if tokenID == 0 {
		return nil, nil
	}
	token, err := model.GetTokenByIds(tokenID, userID)
	if err != nil || token.Status != common.TokenStatusEnabled ||
		(token.ExpiredTime != -1 && token.ExpiredTime < common.GetTimestamp()) {
		return nil, ErrClientLinkUnavailable
	}
	return token, nil
}

// NewClientLink creates a link code for a logged-in user.
func NewClientLink(userID int, tokenID int) (string, error) {
	if !operation_setting.GetClientLinkSetting().Enabled {
		return "", ErrClientLinkUnavailable
	}
	if _, err := clientLinkSelectedToken(userID, tokenID); err != nil {
		return "", err
	}
	code, err := newClientLinkCode(clientLinkUserPrefix)
	if err != nil {
		return "", err
	}
	err = getClientLinkCache().SetWithTTL(clientLinkKey("l:", code), clientLinkEntry{UserID: userID, TokenID: tokenID}, clientLinkTTL)
	return code, err
}

// ShareClientLink returns the user's share code, which lets a new device create an anonymous account.
func ShareClientLink(userID int) (string, error) {
	s := operation_setting.GetClientLinkSetting()
	if !s.Enabled || !s.AnonymousEnabled {
		return "", ErrClientLinkUnavailable
	}
	user, err := model.GetUserById(userID, true)
	if err != nil {
		return "", ErrClientLinkUnavailable
	}
	if user.AffCode == "" { // setup, OAuth and older accounts may not have one yet, as in GetAffCode
		user.AffCode = common.GetRandomString(4)
		if err := user.Update(false); err != nil {
			return "", err
		}
	}
	return clientLinkSharePrefix + user.AffCode, nil
}

// ExchangeClientLink validates a link code and returns a one-time download code bound to the device.
func ExchangeClientLink(code, target string, d Device) (string, error) {
	deviceHash, ok := d.Hash()
	if !ok || !ClientLinkTargetReady(target) {
		return "", ErrClientLinkUnavailable
	}
	if _, known := clientLinkTargets[target]; !known {
		return "", ErrClientLinkUnavailable
	}
	var userID int
	var tokenID int
	switch {
	case strings.HasPrefix(code, clientLinkUserPrefix):
		entry, found, err := getClientLinkCache().Get(clientLinkKey("l:", code))
		if err != nil || !found {
			return "", ErrClientLinkUnavailable
		}
		userID = entry.UserID
		tokenID = entry.TokenID
	case strings.HasPrefix(code, clientLinkSharePrefix) && operation_setting.GetClientLinkSetting().AnonymousEnabled &&
		(target == "workbuddy" || target == "dsh"):
		// Anonymous accounts are limited to the template models, so the template must exist.
		inviterID, err := model.GetUserIdByAffCode(strings.TrimPrefix(code, clientLinkSharePrefix))
		if err != nil || len(clientLinkModelIDs()) == 0 {
			return "", ErrClientLinkUnavailable
		}
		if userID, err = findOrCreateAnonymousUser(deviceHash, inviterID); err != nil {
			return "", err
		}
	default:
		return "", ErrClientLinkUnavailable
	}
	dl, err := newClientLinkCode(clientLinkDownloadPre)
	if err != nil {
		return "", err
	}
	err = getClientLinkCache().SetWithTTL(clientLinkKey("d:", dl), clientLinkEntry{UserID: userID, Target: target, Device: deviceHash, TokenID: tokenID}, clientLinkDownloadTTL)
	return dl, err
}

// RedeemClientLink consumes a download code exactly once and returns the config file body.
func RedeemClientLink(dl, file string, d Device) ([]byte, error) {
	deviceHash, ok := d.Hash()
	if !ok {
		return nil, ErrClientLinkUnavailable
	}
	cache, key := getClientLinkCache(), clientLinkKey("d:", dl)
	entry, found, err := cache.Get(key)
	if err != nil || !found || clientLinkTargets[entry.Target].file != file ||
		subtle.ConstantTimeCompare([]byte(entry.Device), []byte(deviceHash)) != 1 {
		return nil, ErrClientLinkUnavailable
	}
	// The delete count decides the winner when two requests redeem at once.
	deleted, err := cache.DeleteMany([]string{key})
	if err != nil || !deleted[cache.FullKey(key)] {
		return nil, ErrClientLinkUnavailable
	}
	return ClientConfigBody(entry.UserID, entry.Target, entry.TokenID)
}

// ClientConfigBody builds the config file for a user, creating the dedicated token on first use.
func ClientConfigBody(userID int, target string, tokenID int) ([]byte, error) {
	cfg, known := clientLinkTargets[target]
	if !known || !ClientLinkTargetReady(target) {
		return nil, ErrClientLinkUnavailable
	}
	user, err := model.GetUserById(userID, false)
	if err != nil || user.Status != common.UserStatusEnabled {
		return nil, ErrClientLinkUnavailable
	}
	token, err := clientLinkSelectedToken(user.Id, tokenID)
	if err != nil {
		return nil, err
	}
	if token == nil {
		token, err = model.GetUserTokenByName(user.Id, cfg.tokenName)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			key, keyErr := common.GenerateKey()
			if keyErr != nil {
				return nil, keyErr
			}
			token = &model.Token{
				UserId: user.Id, Name: cfg.tokenName, Key: key,
				CreatedTime: common.GetTimestamp(), AccessedTime: common.GetTimestamp(),
				ExpiredTime: -1, UnlimitedQuota: true, AllowUserQuotaQuery: true,
			}
			// CUSTOM(brand): align auto-created per-client tokens with DefaultUseAutoGroup (matches controller/user.go).
			if setting.DefaultUseAutoGroup {
				token.Group = "auto"
			}
			// shortcut: the model limit is fixed at creation; template changes do not reach existing anonymous tokens.
			if user.Remark == clientLinkAnonRemark {
				token.ModelLimitsEnabled, token.ModelLimits = true, strings.Join(clientLinkModelIDs(), ",")
			}
			err = token.Insert()
		}
	}
	if err != nil {
		return nil, err
	}

	s := operation_setting.GetClientLinkSetting()
	apiKey := "sk-" + token.Key
	allowed := clientLinkAvailableModels(user, token)
	if target == "claude" || target == "codex" {
		models := filterClientLinkModelIDs(clientLinkCodingModels(target), allowed)
		seen := make(map[string]struct{}, len(models))
		for _, id := range models {
			seen[id] = struct{}{}
		}
		prefix := "claude-"
		if target == "codex" {
			prefix = "gpt-"
		}
		models = append(models, extraAllowedChatModels(allowed, seen, prefix)...)
		if len(models) == 0 {
			return nil, ErrClientLinkUnavailable
		}
		sortClientLinkModels(models, func(id string) string { return id })
		if target == "codex" {
			return common.Marshal(map[string]any{
				"api_key": apiKey, "base_url": ClientLinkAPIBase() + "/v1", // CUSTOM(brand): use API gateway base
				"models": models, "default_model": models[0],
			})
		}
		var opusModel, sonnetModel, haikuModel string
		for _, model := range models {
			if opusModel == "" && strings.HasPrefix(model, "claude-opus-") {
				opusModel = model
			}
			if sonnetModel == "" && strings.HasPrefix(model, "claude-sonnet-") {
				sonnetModel = model
			}
			if haikuModel == "" && strings.HasPrefix(model, "claude-haiku-") {
				haikuModel = model
			}
		}
		if opusModel == "" {
			opusModel = models[0]
		}
		if sonnetModel == "" {
			sonnetModel = models[0]
		}
		if haikuModel == "" {
			haikuModel = models[0]
		}
		return common.Marshal(map[string]any{
			"api_key": apiKey, "base_url": ClientLinkAPIBase(), "models": models, // CUSTOM(brand): use API gateway base
			"default_model": models[0], "opus_model": opusModel,
			"sonnet_model": sonnetModel, "haiku_model": haikuModel,
		})
	}
	if target == "dsh" {
		providersYAML := filterDshProvidersYAML(s.DshProvidersYaml, allowed)
		return common.Marshal(map[string]string{"key_env": s.DshKeyEnv, "api_key": apiKey, "providers_yaml": providersYAML})
	}
	var entries []map[string]any
	if err := common.UnmarshalJsonStr(s.WorkBuddyModels, &entries); err != nil {
		return nil, ErrClientLinkUnavailable
	}
	filtered := make([]map[string]any, 0, len(entries))
	seen := make(map[string]struct{}, len(entries))
	apiBase := ClientLinkAPIBase() // CUSTOM(brand): use API gateway base
	for _, e := range entries {
		id, _ := e["id"].(string)
		if allowed != nil {
			if _, ok := allowed[id]; !ok {
				continue
			}
		}
		if id != "" {
			seen[id] = struct{}{}
		}
		e["apiKey"] = apiKey
		applyWorkBuddyProtocolDefaults(e, id, apiBase)
		filtered = append(filtered, e)
	}
	for _, id := range extraAllowedChatModels(allowed, seen, "") {
		entry := map[string]any{
			"id":     id,
			"apiKey": apiKey,
		}
		applyWorkBuddyProtocolDefaults(entry, id, apiBase)
		filtered = append(filtered, entry)
	}
	if len(filtered) == 0 {
		return nil, ErrClientLinkUnavailable
	}
	sortClientLinkModels(filtered, func(e map[string]any) string {
		id, _ := e["id"].(string)
		return id
	})
	return common.Marshal(filtered)
}

// clientLinkEffectiveGroups resolves the channel groups reachable by (user, token),
// expanding "auto" via the same group rules used during relay.
func clientLinkEffectiveGroups(user *model.User, token *model.Token) []string {
	userGroup := user.Group
	if userGroup == "" {
		userGroup = "default"
	}
	if token != nil && token.Group != "" && token.Group != "auto" {
		return []string{token.Group}
	}
	if token != nil && token.Group == "auto" {
		if custom, err := token.GetAutoGroups(); err == nil && len(custom) > 0 {
			if filtered := FilterUserTokenAutoGroups(userGroup, custom); len(filtered) > 0 {
				return filtered
			}
		}
		if autoGroups := GetUserAutoGroup(userGroup); len(autoGroups) > 0 {
			return autoGroups
		}
		usable := GetUserUsableGroups(userGroup)
		groups := make([]string, 0, len(usable)+1)
		seen := make(map[string]struct{}, len(usable)+1)
		for g := range usable {
			if g == "" || g == "auto" {
				continue
			}
			seen[g] = struct{}{}
			groups = append(groups, g)
		}
		if _, ok := seen[userGroup]; !ok {
			groups = append(groups, userGroup)
		}
		return groups
	}
	return []string{userGroup}
}

// clientLinkAvailableModels returns the set of models reachable by (user, token),
// or nil when no active/auto-disabled channels exist in the DB (no filtering).
func clientLinkAvailableModels(user *model.User, token *model.Token) map[string]struct{} {
	groups := clientLinkEffectiveGroups(user, token)
	models, ok := model.GetGroupsActiveModels(groups)
	if !ok {
		return nil
	}
	allowed := make(map[string]struct{}, len(models))
	for _, m := range models {
		allowed[m] = struct{}{}
	}
	if token != nil && token.ModelLimitsEnabled {
		tokenAllowed := make(map[string]struct{})
		for _, m := range token.GetModelLimits() {
			m = strings.TrimSpace(m)
			if m == "" {
				continue
			}
			if _, exists := allowed[m]; exists {
				tokenAllowed[m] = struct{}{}
			}
		}
		return tokenAllowed
	}
	return allowed
}

func filterClientLinkModelIDs(ids []string, allowed map[string]struct{}) []string {
	if allowed == nil {
		return ids
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if _, ok := allowed[id]; ok {
			out = append(out, id)
		}
	}
	return out
}

var (
	clientLinkNonChatSubstrings = []string{
		"image", "nano-banana", "seedance", "seedream", "dall-e", "imagen",
		"flux", "midjourney", "sora", "kling", "veo", "runway", "wanx",
		"vidu", "cogvideo", "jimeng", "kolors", "recraft", "ideogram",
		"embedding", "rerank", "tts", "whisper", "moderation", "realtime",
		"transcribe", "audio-preview",
	}
	clientLinkNonChatPrefixes = []string{
		"sd-", "sdxl", "stable-diffusion", "bge-", "jina-embeddings",
	}
)

const (
	ClientProtocolAnthropicMessages = "anthropic-messages"
	ClientProtocolOpenAIResponses   = "openai-responses"
	ClientProtocolOpenAIChat        = "openai-chat"
)

// ClientProtocolCapabilities declares the protocols each client natively understands,
// ordered from richest to fallback. ResolveClientProtocol intersects a model's native
// protocol with this list and falls back to gateway translation when unsupported.
var ClientProtocolCapabilities = map[string][]string{
	"claude":    {ClientProtocolAnthropicMessages},
	"codex":     {ClientProtocolOpenAIResponses},
	"dsh":       {ClientProtocolAnthropicMessages, ClientProtocolOpenAIResponses, ClientProtocolOpenAIChat},
	"workbuddy": {ClientProtocolOpenAIResponses, ClientProtocolOpenAIChat},
}

// ResolvedClientProtocol is the single source of truth for how a client talks to a model.
type ResolvedClientProtocol struct {
	Protocol     string `json:"protocol"`
	Native       string `json:"native"`
	Translated   bool   `json:"translated"`
	Path         string `json:"path"`
	WorkBuddyAPI string `json:"workbuddy_api,omitempty"`
}

// ClientProtocolRule describes a human-facing protocol rule derived from ResolveClientProtocol.
type ClientProtocolRule struct {
	Family     string `json:"family"`
	Protocol   string `json:"protocol"`
	Translated bool   `json:"translated"`
}

// ClientTargetProtocolSummary exposes backend-computed capabilities & rules to the UI.
type ClientTargetProtocolSummary struct {
	Capabilities []string             `json:"capabilities"`
	Rules        []ClientProtocolRule `json:"rules"`
}

// NativeModelProtocol returns the richest native API protocol for a chat model.
func NativeModelProtocol(modelID string) string {
	lower := strings.ToLower(strings.TrimSpace(modelID))
	switch {
	case strings.HasPrefix(lower, "claude-"):
		return ClientProtocolAnthropicMessages
	case strings.HasPrefix(lower, "gpt-") && !strings.Contains(lower, "image"):
		return ClientProtocolOpenAIResponses
	default:
		return ClientProtocolOpenAIChat
	}
}

// ResolveClientProtocol computes (model native protocol ∩ client capabilities).
// Clients that natively support the model's protocol connect directly; otherwise
// they use their fallback protocol and the gateway translates transparently.
func ResolveClientProtocol(target, modelID string) ResolvedClientProtocol {
	native := NativeModelProtocol(modelID)
	caps := ClientProtocolCapabilities[target]
	chosen := ClientProtocolOpenAIChat
	if len(caps) > 0 {
		chosen = caps[len(caps)-1]
		for _, capProto := range caps {
			if capProto == native {
				chosen = native
				break
			}
		}
	}
	res := ResolvedClientProtocol{
		Protocol:   chosen,
		Native:     native,
		Translated: chosen != native,
	}
	switch chosen {
	case ClientProtocolAnthropicMessages:
		res.Path = ""
	case ClientProtocolOpenAIResponses:
		res.Path = "/v1"
		if target == "workbuddy" {
			res.WorkBuddyAPI = "openai-responses"
		}
	default:
		res.Path = "/v1/chat/completions"
	}
	return res
}

// ClientLinkProtocolSummaries returns backend-derived protocol rules per target so UI never drifts.
func ClientLinkProtocolSummaries() map[string]ClientTargetProtocolSummary {
	type sample struct {
		family string
		model  string
	}
	targetSamples := map[string][]sample{
		"workbuddy": {
			{family: "GPT", model: "gpt-6.2-sol"},
			{family: "Claude", model: "claude-opus-5-5"},
			{family: "DeepSeek / GLM / Gemini", model: "deepseek-v4.1-flash"},
		},
		"dsh": {
			{family: "Claude", model: "claude-opus-5-5"},
			{family: "GPT", model: "gpt-6.2-sol"},
			{family: "DeepSeek / Other", model: "deepseek-v4.1-flash"},
		},
		"claude": {
			{family: "Claude", model: "claude-opus-5-5"},
		},
		"codex": {
			{family: "GPT", model: "gpt-6.2-sol"},
		},
	}
	out := make(map[string]ClientTargetProtocolSummary, len(targetSamples))
	for target, samples := range targetSamples {
		caps := append([]string(nil), ClientProtocolCapabilities[target]...)
		rules := make([]ClientProtocolRule, 0, len(samples))
		for _, s := range samples {
			r := ResolveClientProtocol(target, s.model)
			rules = append(rules, ClientProtocolRule{
				Family:     s.family,
				Protocol:   r.Protocol,
				Translated: r.Translated,
			})
		}
		out[target] = ClientTargetProtocolSummary{Capabilities: caps, Rules: rules}
	}
	return out
}

// applyWorkBuddyProtocolDefaults assigns model-appropriate endpoint & api protocol
// for WorkBuddy models.json entries via ResolveClientProtocol unless explicitly overridden in the template.
func applyWorkBuddyProtocolDefaults(entry map[string]any, modelID, apiBase string) {
	resolved := ResolveClientProtocol("workbuddy", modelID)
	if _, hasURL := entry["url"]; !hasURL {
		entry["url"] = apiBase + resolved.Path
	}
	if resolved.WorkBuddyAPI != "" {
		if _, hasAPI := entry["api"]; !hasAPI {
			entry["api"] = resolved.WorkBuddyAPI
		}
	}
}

// isDateSnapshotModel detects date-pinned snapshot suffixes like "-1017", "-260628",
// or "-20250514" so raw upstream snapshots don't leak into auto-appended client lists.
func isDateSnapshotModel(lowerID string) bool {
	idx := strings.LastIndexByte(lowerID, '-')
	if idx < 0 || idx == len(lowerID)-1 {
		return false
	}
	suffix := lowerID[idx+1:]
	if len(suffix) != 4 && len(suffix) != 6 && len(suffix) != 8 {
		return false
	}
	for i := 0; i < len(suffix); i++ {
		if suffix[i] < '0' || suffix[i] > '9' {
			return false
		}
	}
	return true
}

// isClientLinkChatModel reports whether modelID is a text/chat model suitable
// for auto-appending into coding/chat clients (WorkBuddy, DSH, Claude, Codex).
func isClientLinkChatModel(modelID string) bool {
	id := strings.ToLower(strings.TrimSpace(modelID))
	if id == "" || isDateSnapshotModel(id) {
		return false
	}
	for _, p := range clientLinkNonChatPrefixes {
		if strings.HasPrefix(id, p) {
			return false
		}
	}
	for _, sub := range clientLinkNonChatSubstrings {
		if strings.Contains(id, sub) {
			return false
		}
	}
	return true
}

// extraAllowedChatModels returns sorted active chat models in allowed that are
// not yet in seen (and match prefix when non-empty).
func extraAllowedChatModels(allowed, seen map[string]struct{}, prefix string) []string {
	if allowed == nil {
		return nil
	}
	extra := make([]string, 0)
	for id := range allowed {
		if _, exists := seen[id]; exists {
			continue
		}
		if !isClientLinkChatModel(id) {
			continue
		}
		if prefix != "" && !strings.HasPrefix(strings.ToLower(id), prefix) {
			continue
		}
		extra = append(extra, id)
	}
	sort.Strings(extra)
	return extra
}

// filterDshProvidersYAML removes models not in allowed from providers.<name>.models
// and appends new active chat models using yaml.Node AST editing so comments,
// key order, and inline maps stay intact.
func filterDshProvidersYAML(raw string, allowed map[string]struct{}) string {
	if allowed == nil || strings.TrimSpace(raw) == "" {
		return raw
	}
	var doc yaml.Node
	if err := yaml.Unmarshal([]byte(raw), &doc); err != nil || doc.Kind != yaml.DocumentNode || len(doc.Content) == 0 {
		return raw
	}
	root := doc.Content[0]
	if root.Kind != yaml.MappingNode {
		return raw
	}
	providers := yamlMapValue(root, "providers")
	if providers == nil || providers.Kind != yaml.MappingNode {
		return raw
	}
	changed := false
	seen := make(map[string]struct{})
	var openaiResponsesNode, openaiChatNode, claudeModelsNode *yaml.Node
	for i := 0; i+1 < len(providers.Content); i += 2 {
		providerName := strings.ToLower(providers.Content[i].Value)
		providerNode := providers.Content[i+1]
		if providerNode.Kind != yaml.MappingNode {
			continue
		}
		modelsNode := yamlMapValue(providerNode, "models")
		if modelsNode == nil || modelsNode.Kind != yaml.SequenceNode {
			continue
		}
		apiNode := yamlMapValue(providerNode, "api")
		apiVal := ""
		if apiNode != nil {
			apiVal = strings.ToLower(apiNode.Value)
		}
		switch {
		case strings.Contains(apiVal, "anthropic") || strings.Contains(providerName, "claude"):
			if claudeModelsNode == nil {
				claudeModelsNode = modelsNode
			}
		case strings.Contains(apiVal, "responses"):
			if openaiResponsesNode == nil {
				openaiResponsesNode = modelsNode
			}
		default:
			if openaiChatNode == nil {
				openaiChatNode = modelsNode
			}
		}
		kept := make([]*yaml.Node, 0, len(modelsNode.Content))
		for _, item := range modelsNode.Content {
			idNode := yamlMapValue(item, "id")
			if idNode != nil && idNode.Kind == yaml.ScalarNode {
				if _, ok := allowed[idNode.Value]; !ok {
					changed = true
					continue
				}
				seen[idNode.Value] = struct{}{}
			}
			kept = append(kept, item)
		}
		modelsNode.Content = kept
	}
	for _, id := range extraAllowedChatModels(allowed, seen, "") {
		resolved := ResolveClientProtocol("dsh", id)
		var targetNode *yaml.Node
		switch resolved.Protocol {
		case ClientProtocolAnthropicMessages:
			targetNode = claudeModelsNode
		case ClientProtocolOpenAIResponses:
			targetNode = openaiResponsesNode
		default:
			targetNode = openaiChatNode
		}
		if targetNode == nil {
			if openaiChatNode != nil {
				targetNode = openaiChatNode
			} else {
				targetNode = openaiResponsesNode
			}
		}
		if targetNode == nil {
			continue
		}
		targetNode.Content = append(targetNode.Content, dshModelYAMLNode(id))
		changed = true
	}
	for _, modelsNode := range []*yaml.Node{claudeModelsNode, openaiResponsesNode, openaiChatNode} {
		if modelsNode == nil || len(modelsNode.Content) < 2 {
			continue
		}
		before := make([]string, len(modelsNode.Content))
		for i, n := range modelsNode.Content {
			if idNode := yamlMapValue(n, "id"); idNode != nil {
				before[i] = idNode.Value
			}
		}
		sortClientLinkModels(modelsNode.Content, func(n *yaml.Node) string {
			if idNode := yamlMapValue(n, "id"); idNode != nil {
				return idNode.Value
			}
			return ""
		})
		for i, n := range modelsNode.Content {
			id := ""
			if idNode := yamlMapValue(n, "id"); idNode != nil {
				id = idNode.Value
			}
			if before[i] != id {
				changed = true
				break
			}
		}
	}
	if !changed {
		return raw
	}
	var buf bytes.Buffer
	enc := yaml.NewEncoder(&buf)
	enc.SetIndent(2)
	if err := enc.Encode(&doc); err != nil {
		return raw
	}
	_ = enc.Close()
	return buf.String()
}

func dshModelYAMLNode(id string) *yaml.Node {
	inputSeq := &yaml.Node{
		Kind:  yaml.SequenceNode,
		Style: yaml.FlowStyle,
		Content: []*yaml.Node{
			{Kind: yaml.ScalarNode, Value: "text"},
			{Kind: yaml.ScalarNode, Value: "image"},
		},
	}
	return &yaml.Node{
		Kind: yaml.MappingNode,
		Content: []*yaml.Node{
			{Kind: yaml.ScalarNode, Value: "id"},
			{Kind: yaml.ScalarNode, Style: yaml.DoubleQuotedStyle, Value: id},
			{Kind: yaml.ScalarNode, Value: "contextWindow"},
			{Kind: yaml.ScalarNode, Tag: "!!int", Value: "128000"},
			{Kind: yaml.ScalarNode, Value: "maxTokens"},
			{Kind: yaml.ScalarNode, Tag: "!!int", Value: "8192"},
			{Kind: yaml.ScalarNode, Value: "input"},
			inputSeq,
		},
	}
}

func yamlMapValue(m *yaml.Node, key string) *yaml.Node {
	if m == nil || m.Kind != yaml.MappingNode {
		return nil
	}
	for i := 0; i+1 < len(m.Content); i += 2 {
		if m.Content[i].Value == key {
			return m.Content[i+1]
		}
	}
	return nil
}

// findOrCreateAnonymousUser maps a device to one account via its username, so no table is needed.
func findOrCreateAnonymousUser(deviceHash string, inviterID int) (int, error) {
	username := "wb_" + deviceHash[:16]
	var existing model.User
	err := model.DB.Unscoped().Where("username = ?", username).First(&existing).Error
	if err == nil {
		if existing.DeletedAt.Valid || existing.Status != common.UserStatusEnabled {
			return 0, ErrClientLinkUnavailable
		}
		return existing.Id, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return 0, err
	}

	now := time.Now()
	dayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).Unix()
	var created int64
	if err := model.DB.Model(&model.User{}).Where("remark = ? AND created_at >= ?", clientLinkAnonRemark, dayStart).Count(&created).Error; err != nil {
		return 0, err
	}
	if created >= int64(operation_setting.GetClientLinkSetting().AnonymousDailyLimit) {
		return 0, ErrClientLinkUnavailable
	}

	password, err := common.GenerateRandomCharsKey(32) // nobody knows it: the account cannot log in
	if err != nil {
		return 0, err
	}
	user := &model.User{Username: username, Password: password, DisplayName: "WorkBuddy", Role: common.RoleCommonUser, Remark: clientLinkAnonRemark, InviterId: inviterID}
	if err := user.Insert(inviterID); err != nil {
		// Two first requests from one device can race on the unique username.
		if raced := model.DB.Where("username = ?", username).First(&existing).Error; raced == nil {
			return existing.Id, nil
		}
		return 0, err
	}
	return user.Id, nil
}

// CUSTOM(brand): deterministic vendor-category sorting for all client config outputs
// (WorkBuddy models.json, Claude Code, Codex, and DeepSeek Harness).
func sortClientLinkModels[T any](items []T, idOf func(T) string) {
	slices.SortStableFunc(items, func(a, b T) int {
		return compareClientLinkModels(idOf(a), idOf(b))
	})
}

func isOpenAIReasoningModelID(id string) bool {
	for _, prefix := range []string{"o1", "o3", "o4"} {
		if id == prefix || strings.HasPrefix(id, prefix+"-") {
			return true
		}
	}
	return false
}

func clientLinkModelVendorRank(modelID string) int {
	id := strings.ToLower(strings.TrimSpace(modelID))
	switch {
	case strings.HasPrefix(id, "claude-") || strings.HasPrefix(id, "anthropic/"):
		return 0 // Anthropic / Claude
	case strings.HasPrefix(id, "gpt-") || strings.HasPrefix(id, "chatgpt-") ||
		strings.HasPrefix(id, "openai/") || isOpenAIReasoningModelID(id):
		return 1 // OpenAI / GPT
	case strings.HasPrefix(id, "deepseek") || strings.Contains(id, "/deepseek"):
		return 2 // DeepSeek
	case strings.HasPrefix(id, "gemini") || strings.HasPrefix(id, "gemma") || strings.HasPrefix(id, "google/"):
		return 3 // Google / Gemini
	case strings.HasPrefix(id, "glm-") || strings.HasPrefix(id, "chatglm") || strings.HasPrefix(id, "zhipu"):
		return 4 // Zhipu / GLM
	case strings.HasPrefix(id, "qwen") || strings.HasPrefix(id, "qwq"):
		return 5 // Qwen
	case strings.HasPrefix(id, "kimi") || strings.HasPrefix(id, "moonshot"):
		return 6 // Moonshot / Kimi
	case strings.HasPrefix(id, "minimax") || strings.HasPrefix(id, "abab"):
		return 7 // MiniMax
	case strings.HasPrefix(id, "grok") || strings.HasPrefix(id, "x-ai/"):
		return 8 // xAI / Grok
	default:
		return 9 // Other
	}
}

func clientLinkClaudeTierRank(id string) int {
	switch {
	case strings.Contains(id, "opus"):
		return 0
	case strings.Contains(id, "sonnet"):
		return 1
	case strings.Contains(id, "haiku"):
		return 2
	default:
		return 3
	}
}

func extractModelVersionNums(id string) []int {
	var nums []int
	n := len(id)
	for i := 0; i < n; {
		if id[i] >= '0' && id[i] <= '9' {
			j := i
			for j < n && id[j] >= '0' && id[j] <= '9' {
				j++
			}
			if v, err := strconv.Atoi(id[i:j]); err == nil {
				nums = append(nums, v)
			}
			i = j
		} else {
			i++
		}
	}
	return nums
}

func compareClientLinkModels(a, b string) int {
	ra, rb := clientLinkModelVendorRank(a), clientLinkModelVendorRank(b)
	if ra != rb {
		return ra - rb
	}
	la, lb := strings.ToLower(strings.TrimSpace(a)), strings.ToLower(strings.TrimSpace(b))
	if ra == 0 {
		ta, tb := clientLinkClaudeTierRank(la), clientLinkClaudeTierRank(lb)
		if ta != tb {
			return ta - tb
		}
	}
	// Compare numeric version runs descending (e.g. gpt-6.2 > gpt-6.1 > gpt-5.6).
	va, vb := extractModelVersionNums(la), extractModelVersionNums(lb)
	for i := 0; i < len(va) && i < len(vb); i++ {
		if va[i] != vb[i] {
			return vb[i] - va[i]
		}
	}
	if len(va) != len(vb) {
		return len(vb) - len(va)
	}
	if c := strings.Compare(la, lb); c != 0 {
		return c
	}
	return strings.Compare(a, b)
}
