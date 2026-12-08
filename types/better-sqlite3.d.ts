// 环境级类型声明：在无法安装 @types/better-sqlite3 时，为 better-sqlite3 提供最小可用的类型。
// 覆盖 lib/db.ts 及各 API 路由中实际用到的方法（prepare/exec/pragma/transaction），
// 其余以索引签名兜底，既不阻塞编译，也保留基础类型安全。
declare module 'better-sqlite3' {
  export interface RunResult {
    changes: number;
    lastInsertRowid: number | bigint;
  }

  export interface Statement {
    run(...params: any[]): RunResult;
    get(...params: any[]): any;
    all(...params: any[]): any[];
    iterate(...params: any[]): IterableIterator<any>;
  }

  export interface Options {
    readonly?: boolean;
    fileMustExist?: boolean;
    timeout?: number;
    verbose?: ((message?: any, ...additionalArgs: any[]) => void) | null;
  }

  // 默认导出即构造器；其【实例】拥有下述数据库方法
  export default class BetterSqlite3 {
    constructor(path: string, options?: Options);
    prepare(sql: string): Statement;
    exec(sql: string): this;
    pragma(source: string, options?: { readonly?: boolean; simple?: boolean }): any;
    transaction<T extends (...args: any[]) => any>(fn: T): T;
    close(): void;
    [key: string]: any;
  }
}
