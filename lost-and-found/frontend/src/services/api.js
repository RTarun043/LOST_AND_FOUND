
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

async function request(endpoint, options = {}) {
  const isFormData = options.body instanceof FormData

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {})
    }
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data.message || 'Something went wrong')
  }

  return data
}

export const api = {
  // ================= AUTHENTICATION =================

  register: (userData) =>
    request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData)
    }),

  login: (credentials) =>
    request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    }),

  googleLogin: (credential) =>
    request('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential })
    }),

  getProfile: (token) =>
    request('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` }
    }),

  // ================= ITEMS =================

  getItems: (params = {}) => {
    const query = new URLSearchParams(params).toString()
    return request(`/api/items${query ? `?${query}` : ''}`)
  },

  getMyItems: (token) =>
    request('/api/items/mine', {
      headers: { Authorization: `Bearer ${token}` }
    }),

  createItem: (itemData, token) =>
    request('/api/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: itemData
    }),

  updateItem: (id, itemData, token) =>
    request(`/api/items/${id}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: itemData
    }),

  deleteItem: (id, token) =>
    request(`/api/items/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }),

  // ================= CLAIM MANAGEMENT =================

  createClaim: (itemId, message, token) =>
    request(`/api/items/${itemId}/claims`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message })
    }),

  getMyClaims: (token) =>
    request('/api/claims/mine', {
      headers: { Authorization: `Bearer ${token}` }
    }),

  getItemClaims: (itemId, token) =>
    request(`/api/items/${itemId}/claims`, {
      headers: { Authorization: `Bearer ${token}` }
    }),

  reviewClaim: (claimId, decision, token) =>
    request(`/api/claims/${claimId}/review`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ decision })
    }),

  completeClaim: (claimId, token) =>
    request(`/api/claims/${claimId}/complete`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({})
    })
}
