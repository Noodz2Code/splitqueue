/** A problem worth showing to the user as it is. Anything else that's thrown is a bug, and only goes to the terminal. */
export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
