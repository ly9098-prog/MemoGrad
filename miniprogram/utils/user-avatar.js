const DEFAULT_USER_AVATAR = '/assets/images/default-user-avatar.png'

// Presentation only: a fallback must not become an uploaded profile attribute.
function userAvatar(user) {
  const profile = user || {}
  return String(profile.avatar_url || profile.avatarUrl || profile.avatar || '').trim() || DEFAULT_USER_AVATAR
}

module.exports = { DEFAULT_USER_AVATAR, userAvatar }
