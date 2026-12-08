package controller

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestTokenGroupPermissionEnforcement(t *testing.T) {
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(sqlite.Open(t.TempDir()+"/token_group_perm.db"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Token{}))

	prevDB, prevRedis := model.DB, common.RedisEnabled
	origUsable := setting.UserUsableGroups2JSONString()
	origRatio := ratio_setting.GroupRatio2JSONString()
	model.DB, common.RedisEnabled = db, false
	t.Cleanup(func() {
		model.DB, common.RedisEnabled = prevDB, prevRedis
		_ = setting.UpdateUserUsableGroupsByJSONString(origUsable)
		_ = ratio_setting.UpdateGroupRatioByJSONString(origRatio)
	})

	require.NoError(t, ratio_setting.UpdateGroupRatioByJSONString(`{"标准定价":1,"鹅组开发":0.25,"临时测试":1,"XSEEK官方":1}`))
	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{"标准定价":"标准定价","临时测试":"内部测试（请勿调用）"}`))

	normalUser := &model.User{Username: "normal_u", Password: "password-12345", DisplayName: "normal", Role: common.RoleCommonUser, Group: "标准定价"}
	require.NoError(t, normalUser.Insert(0))
	adminUser := &model.User{Username: "admin_u", Password: "password-12345", DisplayName: "admin", Role: common.RoleAdminUser, Group: "标准定价"}
	require.NoError(t, adminUser.Insert(0))

	doAdd := func(u *model.User, group string) map[string]any {
		body, _ := json.Marshal(map[string]any{
			"name":            "tok-" + group,
			"group":           group,
			"unlimited_quota": true,
			"expired_time":    -1,
		})
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(http.MethodPost, "/api/token/", bytes.NewReader(body))
		c.Request.Header.Set("Content-Type", "application/json")
		c.Set("id", u.Id)
		c.Set("role", u.Role)
		AddToken(c)
		var resp map[string]any
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &resp))
		return resp
	}

	// Normal user MUST be rejected when trying to escalate into discounted, enterprise, or internal test groups.
	for _, forbidden := range []string{"鹅组开发", "XSEEK官方", "临时测试"} {
		resp := doAdd(normalUser, forbidden)
		assert.Equal(t, false, resp["success"], "expected normal user to be blocked from group %s", forbidden)
	}

	// Normal user CAN create tokens in their own allowed group or empty group.
	for _, allowed := range []string{"", "标准定价"} {
		resp := doAdd(normalUser, allowed)
		assert.Equal(t, true, resp["success"], "expected normal user to be allowed in group %q: %v", allowed, resp)
	}

	// Admin CAN still create tokens in internal test group.
	adminResp := doAdd(adminUser, "临时测试")
	assert.Equal(t, true, adminResp["success"], "expected admin to be allowed in 临时测试: %v", adminResp)
}
