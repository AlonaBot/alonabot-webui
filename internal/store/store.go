// Package store 维护官方 WebUI 受管 SQLite 的表结构迁移、事务及持久化读写。
//
// 表结构定义在 schema.sql 中，覆盖统计分桶、已见用户、更新已读版本与商店快照缓存；
// 本包只负责数据持久化，不承载业务规则或 HTTP 编排。
package store

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"time"

	"github.com/AlonaBot/AlonaBot/sdk"
	"github.com/AlonaBot/AlonaBot/sdk/sqlitedb"
)

//go:embed schema.sql
var schema string

// AccountBucket 记录某小时内单个账号实例的收发消息计数。
type AccountBucket struct {
	InstanceID string `json:"instance_id"`
	Incoming   int64  `json:"incoming"`
	Outgoing   int64  `json:"outgoing"`
}

// CommandBucket 记录某小时内单条命令路由按结果分类的调用次数与累计耗时。
type CommandBucket struct {
	PluginID    string `json:"plugin_id"`
	RouteID     string `json:"route_id"`
	CommandName string `json:"command_name"`
	Result      string `json:"result"`
	Count       int64  `json:"count"`
	DurationMS  int64  `json:"duration_ms"` // 桶内该命令与结果的累计耗时，单位毫秒
}

// HourBucket 汇总单个当地小时内的总量、账号分桶与命令分桶。
type HourBucket struct {
	Hour       string          `json:"hour"`
	Incoming   int64           `json:"incoming"`
	Outgoing   int64           `json:"outgoing"`
	SendErrors int64           `json:"send_errors"`
	Accounts   []AccountBucket `json:"accounts"`
	Commands   []CommandBucket `json:"commands"`
}

// Statistics 表示观测区间内的完整统计快照。
type Statistics struct {
	Timezone      string       `json:"timezone"`
	ObservedSince string       `json:"observed_since"`
	Buckets       []HourBucket `json:"buckets"`
}

// SeenUser 记录曾经在入站消息中出现过的用户及其最近展示名。
type SeenUser struct {
	User        string `json:"user"`
	DisplayName string `json:"display_name"`
	FirstSeenAt string `json:"first_seen_at"`
	LastSeenAt  string `json:"last_seen_at"`
}

// Register 登记受管 SQLite 迁移，并在组件就绪后记录首次观测起点。
func Register(p *sdk.Plugin) {
	sqlitedb.Migrations(p, []sqlitedb.Migration{{ID: 1, Up: func(ctx context.Context, tx *sql.Tx) error { _, err := tx.ExecContext(ctx, schema); return err }}})
	p.OnReady(func(ctx context.Context) error {
		db, err := sqlitedb.Open(ctx)
		if err != nil {
			return err
		}
		_, err = db.ExecContext(ctx, "INSERT OR IGNORE INTO observation(key,value) VALUES('observed_since',?)", time.Now().Format(time.RFC3339Nano))
		return err
	})
}

// Transaction 在受管 SQLite 上开启事务并执行 fn；失败时回滚并合并错误。
func Transaction(ctx context.Context, fn func(*sql.Tx) error) (err error) {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		if e := tx.Rollback(); e != nil && !errors.Is(e, sql.ErrTxDone) {
			err = errors.Join(err, e)
		}
	}()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// ReadCache 读取指定键的持久化缓存快照；未命中时 found 为 false。
func ReadCache(ctx context.Context, key string) (body []byte, fetchedAt string, found bool, err error) {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return nil, "", false, err
	}
	err = db.QueryRowContext(ctx, "SELECT body,fetched_at FROM fetch_cache WHERE key=?", key).Scan(&body, &fetchedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", false, nil
	}
	if err != nil {
		return nil, "", false, err
	}
	return body, fetchedAt, true, nil
}

// WriteCache 覆盖写入指定键的缓存正文与抓取时间。
func WriteCache(ctx context.Context, key string, body []byte, fetchedAt string) error {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "INSERT INTO fetch_cache(key,body,fetched_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET body=excluded.body,fetched_at=excluded.fetched_at", key, body, fetchedAt)
	return err
}

// SeenVersion 读取组件已确认阅读的版本号；无记录时返回 nil。
func SeenVersion(ctx context.Context, component string) (*string, error) {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return nil, err
	}
	var version *string
	err = db.QueryRowContext(ctx, "SELECT version FROM seen_version WHERE component=?", component).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return version, err
}

// UpdateSeenVersion 在事务内检查已有版本并在 shouldReplace 返回 true 时推进已读版本。
func UpdateSeenVersion(ctx context.Context, component, version string, shouldReplace func(current string) bool) error {
	return Transaction(ctx, func(tx *sql.Tx) error {
		var current string
		err := tx.QueryRowContext(ctx, "SELECT version FROM seen_version WHERE component=?", component).Scan(&current)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil && !shouldReplace(current) {
			return nil
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO seen_version(component,version) VALUES(?,?) ON CONFLICT(component) DO UPDATE SET version=excluded.version", component, version)
		return err
	})
}

// ClaimEvent 记录已处理事件 ID，仅首次写入时返回 true。
func ClaimEvent(ctx context.Context, tx *sql.Tx, id string) (bool, error) {
	result, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO processed_event(id) VALUES(?)", id)
	if err != nil {
		return false, err
	}
	n, err := result.RowsAffected()
	return n == 1, err
}

// IncrementBuckets 累加指定小时的全局与账号收发计数。
func IncrementBuckets(ctx context.Context, tx *sql.Tx, hour int64, instance string, incoming, outgoing, failed int) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO hour_bucket(hour,incoming,outgoing,send_errors) VALUES(?,?,?,?) ON CONFLICT(hour) DO UPDATE SET incoming=incoming+excluded.incoming,outgoing=outgoing+excluded.outgoing,send_errors=send_errors+excluded.send_errors", hour, incoming, outgoing, failed)
	if err != nil {
		return err
	}
	if incoming+outgoing == 0 {
		return nil
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO account_bucket(hour,instance_id,incoming,outgoing) VALUES(?,?,?,?) ON CONFLICT(hour,instance_id) DO UPDATE SET incoming=incoming+excluded.incoming,outgoing=outgoing+excluded.outgoing", hour, instance, incoming, outgoing)
	return err
}

// UpsertSeenUser 写入或更新已见用户记录，仅在时间更新时刷新展示名。
func UpsertSeenUser(ctx context.Context, tx *sql.Tx, user, displayName, at string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO seen_user(user,display_name,first_seen_at,last_seen_at) VALUES(?,?,?,?) ON CONFLICT(user) DO UPDATE SET display_name=CASE WHEN excluded.last_seen_at>=last_seen_at THEN excluded.display_name ELSE display_name END,first_seen_at=min(first_seen_at,excluded.first_seen_at),last_seen_at=max(last_seen_at,excluded.last_seen_at)`, user, displayName, at, at)
	return err
}

// IncrementCommandBucket 累加单条命令路由的调用次数与累计耗时。
func IncrementCommandBucket(ctx context.Context, tx *sql.Tx, hour int64, pluginID, routeID, commandName, result string, durationMS int64) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO command_bucket(hour,plugin_id,route_id,command_name,result,count,duration_ms) VALUES(?,?,?,?,?,1,?) ON CONFLICT(hour,plugin_id,route_id,command_name,result) DO UPDATE SET count=count+1,duration_ms=duration_ms+excluded.duration_ms`, hour, pluginID, routeID, commandName, result, durationMS)
	return err
}

// ReadStatistics 在同一事务快照内读取指定观测区间的统计分桶。
func ReadStatistics(ctx context.Context, now time.Time, span time.Duration, hourStart func(time.Time) time.Time) (Statistics, error) {
	value := Statistics{Timezone: time.Local.String(), Buckets: []HourBucket{}}
	err := Transaction(ctx, func(tx *sql.Tx) error {
		// 1. 时窗与采集起点共同限定真实观测区间，小时键保留绝对时间。
		if err := tx.QueryRowContext(ctx, "SELECT value FROM observation WHERE key='observed_since'").Scan(&value.ObservedSince); err != nil {
			return err
		}
		start, end := hourStart(now.Add(-span)), hourStart(now)
		observed, err := time.Parse(time.RFC3339Nano, value.ObservedSince)
		if err != nil {
			return err
		}
		if first := hourStart(observed.In(time.Local)); first.After(start) {
			start = first
		}

		positions := map[int64]int{}
		for at := start; !at.After(end); at = at.Add(time.Hour) {
			positions[at.Unix()] = len(value.Buckets)
			value.Buckets = append(value.Buckets, HourBucket{Hour: at.In(time.Local).Format(time.RFC3339), Accounts: []AccountBucket{}, Commands: []CommandBucket{}})
		}

		// 2. 在同一快照内依次填充总量、账号与命令，空小时保留真实零值。
		rows, err := tx.QueryContext(ctx, "SELECT hour,incoming,outgoing,send_errors FROM hour_bucket WHERE hour>=? AND hour<=? ORDER BY hour", start.Unix(), end.Unix())
		if err != nil {
			return err
		}
		for rows.Next() {
			var hour, in, out, failed int64
			if err := rows.Scan(&hour, &in, &out, &failed); err != nil {
				return errors.Join(err, rows.Close())
			}
			bucket := &value.Buckets[positions[hour]]
			bucket.Incoming = in
			bucket.Outgoing = out
			bucket.SendErrors = failed
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		rows, err = tx.QueryContext(ctx, "SELECT hour,instance_id,incoming,outgoing FROM account_bucket WHERE hour>=? AND hour<=? ORDER BY hour,instance_id", start.Unix(), end.Unix())
		if err != nil {
			return err
		}
		for rows.Next() {
			var hour int64
			var account AccountBucket
			if err := rows.Scan(&hour, &account.InstanceID, &account.Incoming, &account.Outgoing); err != nil {
				return errors.Join(err, rows.Close())
			}
			bucket := &value.Buckets[positions[hour]]
			bucket.Accounts = append(bucket.Accounts, account)
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		rows, err = tx.QueryContext(ctx, "SELECT hour,plugin_id,route_id,command_name,result,count,duration_ms FROM command_bucket WHERE hour>=? AND hour<=? ORDER BY hour,plugin_id,route_id,command_name,result", start.Unix(), end.Unix())
		if err != nil {
			return err
		}
		for rows.Next() {
			var hour int64
			var command CommandBucket
			if err := rows.Scan(&hour, &command.PluginID, &command.RouteID, &command.CommandName, &command.Result, &command.Count, &command.DurationMS); err != nil {
				return errors.Join(err, rows.Close())
			}
			bucket := &value.Buckets[positions[hour]]
			bucket.Commands = append(bucket.Commands, command)
		}
		return errors.Join(rows.Err(), rows.Close())
	})
	return value, err
}

// ListUsers 按用户键升序返回全部已见用户。
func ListUsers(ctx context.Context) ([]SeenUser, error) {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return nil, err
	}
	users := []SeenUser{}
	rows, err := db.QueryContext(ctx, "SELECT user,display_name,first_seen_at,last_seen_at FROM seen_user ORDER BY user")
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var user SeenUser
		if err := rows.Scan(&user.User, &user.DisplayName, &user.FirstSeenAt, &user.LastSeenAt); err != nil {
			return nil, errors.Join(err, rows.Close())
		}
		users = append(users, user)
	}
	return users, errors.Join(rows.Err(), rows.Close())
}

// DeleteUser 按用户键删除单条已见用户记录。
func DeleteUser(ctx context.Context, user string) error {
	db, err := sqlitedb.Open(ctx)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "DELETE FROM seen_user WHERE user=?", user)
	return err
}
