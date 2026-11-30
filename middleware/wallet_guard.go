package middleware

import (
	"net/http"

	"github.com/QuantumNous/new-api/model"

	"github.com/gin-gonic/gin"
)

// CUSTOM(brand): block self-service top-up and subscription purchases for accounts with hide_wallet enabled.
func RequireSelfTopUpAllowed() gin.HandlerFunc {
	return func(c *gin.Context) {
		userId := c.GetInt("id")
		if userId <= 0 {
			c.Next()
			return
		}
		setting, err := model.GetUserSetting(userId, false)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"success": false,
				"message": "Failed to verify account billing permissions",
			})
			c.Abort()
			return
		}
		if setting.HideWallet {
			c.JSON(http.StatusForbidden, gin.H{
				"success": false,
				"message": "Self-service top-up is disabled for this account",
			})
			c.Abort()
			return
		}
		c.Next()
	}
}
