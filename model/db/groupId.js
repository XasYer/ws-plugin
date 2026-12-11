import { createIdentityStore } from './identity.js'

const store = createIdentityStore('group')
export const groupIdTable = store.model
export const saveGroupId = store.save
export const findGroupId = store.find
export const updateGroupId = store.update
export const deleteGroupId = store.remove
