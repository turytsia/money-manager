export interface SqlStatement {
  /** One statement, with `$1`, `$2`, ... for the parameters. */
  text: string;
  params?: ReadonlyArray<unknown>;
}

export type SqlRow = Record<string, unknown>;

/**
 * How the Postgres adapter reaches a database. It is kept to what Neon's
 * HTTP driver can do, so every driver can implement it. Moving to another
 * Postgres host or driver means writing one of these.
 */
export interface SqlClient {
  query: (statement: SqlStatement) => Promise<Array<SqlRow>>;
  /**
   * Runs the statements as one transaction: all of them or none. A
   * statement cannot use the result of an earlier one.
   */
  transaction: (
    statements: ReadonlyArray<SqlStatement>,
  ) => Promise<Array<Array<SqlRow>>>;
  close: () => Promise<void>;
}
