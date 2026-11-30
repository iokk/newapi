package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func setupWalletGuardTestDB(t *testing.T) {
	t.Helper()
	gin.SetMode(gin.TestMode)

	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}))

	oldDB := model.DB
	oldRedis := common.RedisEnabled
	model.DB = db
	common.RedisEnabled = false
	t.Cleanup(func() {
		model.DB = oldDB
		common.RedisEnabled = oldRedis
	})
}

func TestRequireSelfTopUpAllowedAndPreservesOtherSettings(t *testing.T) {
	setupWalletGuardTestDB(t)

	user := model.User{
		Username: "xseek-managed-user",
		Password: "unused-password-hash",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
		Group:    "XSEEK官方",
		AffCode:  "wallet-guard-test",
	}
	user.SetSetting(dto.UserSetting{
		Language:       "zh",
		SidebarModules: `{"chat":{"enabled":true}}`,
	})
	require.NoError(t, model.DB.Create(&user).Error)

	router := gin.New()
	router.POST("/test-pay", func(c *gin.Context) {
		c.Set("id", user.Id)
		c.Next()
	}, RequireSelfTopUpAllowed(), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"success": true})
	})

	// Default (hide_wallet=false): allowed.
	w1 := httptest.NewRecorder()
	router.ServeHTTP(w1, httptest.NewRequest(http.MethodPost, "/test-pay", nil))
	assert.Equal(t, http.StatusOK, w1.Code)

	// Enable hide_wallet via admin helper: blocked with 403 and preserves existing preferences.
	require.NoError(t, model.UpdateUserHideWalletWithTx(model.DB, user.Id, true))

	var reloaded model.User
	require.NoError(t, model.DB.First(&reloaded, user.Id).Error)
	gotSetting := reloaded.GetSetting()
	assert.True(t, gotSetting.HideWallet)
	assert.Equal(t, "zh", gotSetting.Language)
	assert.Equal(t, `{"chat":{"enabled":true}}`, gotSetting.SidebarModules)

	w2 := httptest.NewRecorder()
	router.ServeHTTP(w2, httptest.NewRequest(http.MethodPost, "/test-pay", nil))
	assert.Equal(t, http.StatusForbidden, w2.Code)

	// Re-enable self-service top-up: allowed again.
	require.NoError(t, model.UpdateUserHideWalletWithTx(model.DB, user.Id, false))
	w3 := httptest.NewRecorder()
	router.ServeHTTP(w3, httptest.NewRequest(http.MethodPost, "/test-pay", nil))
	assert.Equal(t, http.StatusOK, w3.Code)
}
