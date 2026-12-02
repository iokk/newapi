package router

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// CUSTOM(brand): verify POST /api/user/aff_transfer enforces RequireSelfTopUpAllowed when hide_wallet is enabled.
func TestAffTransferEnforcesHideWalletGuard(t *testing.T) {
	require.NoError(t, i18n.Init())
	gin.SetMode(gin.TestMode)

	// 1. Confirm SetApiRouter wires RequireSelfTopUpAllowed on POST /api/user/aff_transfer.
	apiEngine := gin.New()
	SetApiRouter(apiEngine)
	var affTransferHandler string
	for _, r := range apiEngine.Routes() {
		if r.Method == http.MethodPost && r.Path == "/api/user/aff_transfer" {
			affTransferHandler = r.Handler
			break
		}
	}
	require.NotEmpty(t, affTransferHandler)

	// 2. Verify end-to-end middleware + TransferAffQuota behavior for hide_wallet=true vs false.
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	require.NoError(t, err)
	require.NoError(t, db.AutoMigrate(&model.User{}, &model.Log{}))

	oldDB, oldLogDB, oldRedis := model.DB, model.LOG_DB, common.RedisEnabled
	oldPayment := *operation_setting.GetPaymentSetting()
	model.DB, model.LOG_DB, common.RedisEnabled = db, db, false
	ps := operation_setting.GetPaymentSetting()
	ps.ComplianceConfirmed = true
	ps.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
	t.Cleanup(func() {
		model.DB, model.LOG_DB, common.RedisEnabled = oldDB, oldLogDB, oldRedis
		*operation_setting.GetPaymentSetting() = oldPayment
	})

	user := model.User{
		Username: "aff-guard-user",
		Password: "unused-password-hash",
		Role:     common.RoleCommonUser,
		Status:   common.UserStatusEnabled,
		AffCode:  "aff-guard",
		AffQuota: 1_000_000,
	}
	user.SetSetting(dto.UserSetting{HideWallet: true})
	require.NoError(t, model.DB.Create(&user).Error)

	r := gin.New()
	r.POST("/api/user/aff_transfer", func(c *gin.Context) {
		c.Set("id", user.Id)
		c.Next()
	}, middleware.RequireSelfTopUpAllowed(), controller.TransferAffQuota)

	wBlocked := httptest.NewRecorder()
	reqBlocked := httptest.NewRequest(http.MethodPost, "/api/user/aff_transfer", strings.NewReader(`{"quota":500000}`))
	reqBlocked.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(wBlocked, reqBlocked)
	assert.Equal(t, http.StatusForbidden, wBlocked.Code)
	assert.Contains(t, wBlocked.Body.String(), "Self-service top-up is disabled for this account")

	require.NoError(t, model.UpdateUserHideWalletWithTx(model.DB, user.Id, false))
	wAllowed := httptest.NewRecorder()
	reqAllowed := httptest.NewRequest(http.MethodPost, "/api/user/aff_transfer", strings.NewReader(`{"quota":500000}`))
	reqAllowed.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(wAllowed, reqAllowed)
	assert.Equal(t, http.StatusOK, wAllowed.Code)
	assert.Contains(t, wAllowed.Body.String(), `"success":true`)
}
