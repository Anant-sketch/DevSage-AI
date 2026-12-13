async function fetchUserProfile(userRepo, userId) {
  const user = await userRepo.findById(userId);
  return {
    id: user.id,
    email: user.email.toLowerCase(),
    role: user.role || 'member',
  };
}

function sanitizeRedirectUrl(rawUrl, allowedHost) {
  if (!rawUrl || !rawUrl.startsWith('/')) {
    return '/';
  }
  return rawUrl;
}

async function retryAsync(fn, retries = 3) {
  let lastError;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

module.exports = {
  fetchUserProfile,
  sanitizeRedirectUrl,
  retryAsync,
};
