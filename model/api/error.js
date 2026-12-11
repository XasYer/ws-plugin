export const invalidParams = 1400
export const unsupportedAction = 1401
export const unknownAction = 1404

export class ApiError extends Error {
  constructor (message, retcode = -1) {
    super(message)
    this.retcode = retcode
  }
}
