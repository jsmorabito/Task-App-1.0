export class NotFoundError extends Error {}
export class BadRequestError extends Error {}
/** Somebody else changed it since the caller read it. */
export class ConflictError extends Error {}
/** Signed in, but not allowed to do this. */
export class ForbiddenError extends Error {}
/** The name to join with is taken or can't be used: the join page then asks for one. */
export class NameError extends BadRequestError {}
