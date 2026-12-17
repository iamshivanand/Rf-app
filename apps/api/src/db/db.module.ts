import { Global, Inject, Module, type OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

export const DB = Symbol("RFAPP_DB");
const DB_CLIENT = Symbol("RFAPP_DB_CLIENT");

export type Database = PostgresJsDatabase<typeof schema>;

@Global()
@Module({
  providers: [
    {
      provide: DB_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.getOrThrow<string>("DATABASE_URL");
        return postgres(url, {
          max: 10,
          idle_timeout: 20,
          onnotice: () => {},
        });
      },
    },
    {
      provide: DB,
      inject: [DB_CLIENT],
      useFactory: (client: ReturnType<typeof postgres>): Database => drizzle(client, { schema }),
    },
  ],
  exports: [DB],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(@Inject(DB_CLIENT) private readonly client: ReturnType<typeof postgres>) {}

  async onModuleDestroy() {
    await this.client.end({ timeout: 5 });
  }
}
