import { createIdentityStore } from './identity.js'

const store = createIdentityStore('user')
export const userIdTable = store.model
export const saveUserId = store.save
export const findUserId = store.find
export const updateUserId = store.update
export const deleteUserId = store.remove
