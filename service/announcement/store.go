package announcement

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/cloudreve/Cloudreve/v4/pkg/conf"
)

type database interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

type Store struct {
	db      database
	dialect conf.DBType
	mu      sync.Mutex
	changed chan struct{}
	readers map[int]*subscription
}

type subscription struct {
	signal chan struct{}
	refs   int
}

// Use the same database and connection pool as the rest of Cloudreve.
// Local tables are independent of the upstream Ent schema version.
func New(ctx context.Context, db database, dialect conf.DBType) (*Store, error) {
	id := "INTEGER PRIMARY KEY AUTOINCREMENT"
	body := "TEXT"
	switch dialect {
	case conf.PostgresDB:
		id = "BIGSERIAL PRIMARY KEY"
	case conf.MySqlDB, conf.MariaDB:
		id = "BIGINT PRIMARY KEY AUTO_INCREMENT"
		body = "MEDIUMTEXT"
	}
	for _, ddl := range []string{
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS announcements (
            id %s, title VARCHAR(120) NOT NULL, body %s NOT NULL,
            author_id BIGINT NOT NULL, published_at BIGINT NOT NULL
        )`, id, body),
		`CREATE TABLE IF NOT EXISTS announcement_reads (
            announcement_id BIGINT NOT NULL, user_id BIGINT NOT NULL,
            PRIMARY KEY (user_id, announcement_id),
            FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
        )`,
	} {
		if _, err := db.ExecContext(ctx, ddl); err != nil {
			return nil, err
		}
	}
	return &Store{db: db, dialect: dialect, changed: make(chan struct{}), readers: make(map[int]*subscription)}, nil
}

// Only fixed SQL statements use this helper. All values remain bound arguments.
func (s *Store) bind(query string) string {
	if s.dialect != conf.PostgresDB {
		return query
	}
	for i := 1; strings.Contains(query, "?"); i++ {
		query = strings.Replace(query, "?", fmt.Sprintf("$%d", i), 1)
	}
	return query
}

type Announcement struct {
	ID          int64  `json:"id"`
	Title       string `json:"title"`
	Body        string `json:"body,omitempty"`
	PublishedAt int64  `json:"published_at"`
	Read        bool   `json:"read"`
}

type Status struct {
	Latest  int64  `json:"latest"`
	Total   int    `json:"total"`
	Unread  int    `json:"unread"`
	Version string `json:"version"`
}

func (s *Store) Publish(ctx context.Context, user int, title, body string) error {
	_, err := s.db.ExecContext(ctx, s.bind("INSERT INTO announcements (title,body,author_id,published_at) VALUES (?,?,?,?)"), title, body, user, time.Now().UnixMilli())
	if err == nil {
		s.broadcast()
	}
	return err
}

func (s *Store) Withdraw(ctx context.Context, id int64) error {
	result, err := s.db.ExecContext(ctx, s.bind("DELETE FROM announcements WHERE id=?"), id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return sql.ErrNoRows
	}
	s.broadcast()
	return nil
}

func (s *Store) broadcast() {
	s.mu.Lock()
	defer s.mu.Unlock()
	close(s.changed)
	s.changed = make(chan struct{})
}

func (s *Store) MarkRead(ctx context.Context, user int, id int64) error {
	query := `INSERT INTO announcement_reads (user_id,announcement_id)
        SELECT ?,id FROM announcements WHERE id=?`
	if s.dialect == conf.MySqlDB || s.dialect == conf.MariaDB {
		query += " ON DUPLICATE KEY UPDATE user_id=?"
	} else {
		query += " ON CONFLICT (user_id,announcement_id) DO NOTHING"
	}
	args := []any{user, id}
	if s.dialect == conf.MySqlDB || s.dialect == conf.MariaDB {
		args = append(args, user)
	}
	result, err := s.db.ExecContext(ctx, s.bind(query), args...)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil || n == 0 {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if sub := s.readers[user]; sub != nil {
		close(sub.signal)
		sub.signal = make(chan struct{})
	}
	return nil
}

const PageSize = 15

func (s *Store) List(ctx context.Context, user, page int) ([]Announcement, error) {
	rows, err := s.db.QueryContext(ctx, s.bind(`SELECT a.id,a.title,a.published_at,CASE WHEN r.user_id IS NULL THEN 0 ELSE 1 END
        FROM announcements a LEFT JOIN announcement_reads r ON a.id=r.announcement_id AND r.user_id=?
        ORDER BY a.id DESC LIMIT ? OFFSET ?`), user, PageSize, (page-1)*PageSize)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Announcement, 0, PageSize)
	for rows.Next() {
		var a Announcement
		if err := rows.Scan(&a.ID, &a.Title, &a.PublishedAt, &a.Read); err != nil {
			return nil, err
		}
		items = append(items, a)
	}
	return items, rows.Err()
}

func (s *Store) Detail(ctx context.Context, id int64) (*Announcement, error) {
	rows, err := s.db.QueryContext(ctx, s.bind("SELECT id,title,body,published_at FROM announcements WHERE id=?"), id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, sql.ErrNoRows
	}
	var a Announcement
	if err := rows.Scan(&a.ID, &a.Title, &a.Body, &a.PublishedAt); err != nil {
		return nil, err
	}
	return &a, nil
}

func (s *Store) status(ctx context.Context, user int) (*Status, error) {
	rows, err := s.db.QueryContext(ctx, s.bind(`SELECT COALESCE(MAX(a.id),0),COUNT(*),COUNT(*)-COUNT(r.user_id)
        FROM announcements a LEFT JOIN announcement_reads r ON a.id=r.announcement_id AND r.user_id=?`), user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	if !rows.Next() {
		if err := rows.Err(); err != nil {
			return nil, err
		}
		return nil, sql.ErrNoRows
	}
	var st Status
	if err := rows.Scan(&st.Latest, &st.Total, &st.Unread); err != nil {
		return nil, err
	}
	st.Version = fmt.Sprintf("%d-%d-%d", st.Latest, st.Total, st.Unread)
	return &st, nil
}

// Subscribe before reading so a write between the query and the wait cannot
// be missed. Waiting never occupies a DB connection, even on single-pool SQLite.
func (s *Store) Watch(ctx context.Context, user int, since string) (*Status, error) {
	s.mu.Lock()
	sub := s.readers[user]
	if sub == nil {
		sub = &subscription{signal: make(chan struct{})}
		s.readers[user] = sub
	}
	sub.refs++
	all, mine := s.changed, sub.signal
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		sub.refs--
		if sub.refs == 0 {
			delete(s.readers, user)
		}
	}()
	st, err := s.status(ctx, user)
	if err != nil || st.Version != since {
		return st, err
	}
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(25 * time.Second):
		return st, nil
	case <-all:
	case <-mine:
	}
	return s.status(ctx, user)
}
