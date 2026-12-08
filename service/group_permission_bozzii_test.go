package service

import (
	"testing"

	"github.com/QuantumNous/new-api/setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetUserUsableGroupsBlocksInternalRestrictedGroups(t *testing.T) {
	orig := setting.UserUsableGroups2JSONString()
	t.Cleanup(func() {
		_ = setting.UpdateUserUsableGroupsByJSONString(orig)
	})

	require.NoError(t, setting.UpdateUserUsableGroupsByJSONString(`{
		"标准定价": "标准定价",
		"临时测试": "内部测试（请勿调用）",
		"内部灰度": "灰度通道",
		"qa_only": "内部测试组"
	}`))

	// Ordinary user in 标准定价 must never see internal/test groups even if misconfigured in UserUsableGroups.
	usable := GetUserUsableGroups("标准定价")
	assert.Contains(t, usable, "标准定价")
	assert.NotContains(t, usable, "临时测试")
	assert.NotContains(t, usable, "内部灰度")
	assert.NotContains(t, usable, "qa_only")
	assert.False(t, GroupInUserUsableGroups("标准定价", "临时测试"))

	// A user explicitly assigned to 临时测试 still retains access to their own group.
	internalUser := GetUserUsableGroups("临时测试")
	assert.Contains(t, internalUser, "临时测试")
	assert.Contains(t, internalUser, "标准定价")
}
