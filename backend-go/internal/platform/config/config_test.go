package config

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/spf13/viper"
	"github.com/stretchr/testify/require"
)

func TestLoadConfigAppliesEnvironmentOverrides(t *testing.T) {
	t.Setenv("SERVER_PORT", "5500")
	t.Setenv("DATABASE_DSN", "postgres://postgres:postgres@localhost:5432/postgres")
	t.Setenv("CORS_ORIGINS", "http://localhost:3301,http://127.0.0.1:3301")

	viper.Reset()
	t.Cleanup(func() {
		viper.Reset()
		AppConfig = nil
	})

	require.NoError(t, LoadConfig("./definitely-missing"))
	require.NotNil(t, AppConfig)
	require.Equal(t, "5500", AppConfig.Server.Port)
	require.Equal(t, "postgres://postgres:postgres@localhost:5432/postgres", AppConfig.Database.DSN)
	require.Equal(t, []string{"http://localhost:3301", "http://127.0.0.1:3301"}, AppConfig.CORS.Origins)
}

func TestDatabaseMode(t *testing.T) {
	for _, tc := range []struct {
		name, yamlMode, env, want string
	}{
		{name: "default", want: DatabaseAuto},
		{name: "yaml embedded", yamlMode: DatabaseEmbedded, want: DatabaseEmbedded},
		{name: "env overrides yaml", yamlMode: DatabaseEmbedded, env: DatabaseExternal, want: DatabaseExternal},
		{name: "bad mode", env: "typo"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("DATABASE_MODE", tc.env)
			t.Setenv("DATABASE_DSN", "")
			viper.Reset()
			t.Cleanup(func() { viper.Reset(); AppConfig = nil })
			dir := t.TempDir()
			if tc.yamlMode != "" {
				require.NoError(t, os.WriteFile(filepath.Join(dir, "config.yaml"), []byte("database:\n  mode: "+tc.yamlMode+"\n"), 0o600))
			}
			err := LoadConfig(dir)
			if tc.want == "" {
				require.ErrorContains(t, err, "database.mode")
				return
			}
			require.NoError(t, err)
			require.Equal(t, tc.want, AppConfig.Database.Mode)
			require.Contains(t, AppConfig.Database.DSN, "dbname=syntopica")
		})
	}
}

func TestServerPortDefaultsTo5100(t *testing.T) {
	viper.Reset()
	t.Cleanup(func() {
		viper.Reset()
		AppConfig = nil
	})

	require.NoError(t, LoadConfig("./definitely-missing"))
	require.NotNil(t, AppConfig)
	require.Equal(t, "5100", AppConfig.Server.Port)
}

func TestServerListenAddrEnvOverride(t *testing.T) {
	t.Setenv("SERVER_PORT", "5500")
	t.Setenv("SERVER_LISTEN_ADDR", "127.0.0.1:0")

	viper.Reset()
	t.Cleanup(func() {
		viper.Reset()
		AppConfig = nil
	})

	require.NoError(t, LoadConfig("./definitely-missing"))
	require.NotNil(t, AppConfig)
	require.Equal(t, "127.0.0.1:0", AppConfig.Server.ListenAddr)
	// SERVER_LISTEN_ADDR 优先于 SERVER_PORT。
	require.Equal(t, "127.0.0.1:0", AppConfig.Server.ResolveListenAddr())
}

func TestServerListenAddrMethod(t *testing.T) {
	require.Equal(t, ":5100", (ServerConfig{Port: "5100"}).ResolveListenAddr(),
		"未配置 ListenAddr 时保持既有 :5100 行为")
	require.Equal(t, "127.0.0.1:0", (ServerConfig{Port: "5100", ListenAddr: "127.0.0.1:0"}).ResolveListenAddr(),
		"配置 ListenAddr 时优先于 Port")
}

func TestAllowDestructiveMigrationsEnvOverride(t *testing.T) {
	cases := []struct {
		name string
		env  string
		set  bool
		want bool
	}{
		{name: "enabled when value is 1", env: "1", set: true, want: true},
		{name: "disabled when unset", env: "", set: false, want: false},
		{name: "disabled when value is not 1", env: "true", set: true, want: false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.set {
				t.Setenv("MIGRATIONS_ALLOW_DESTRUCTIVE", tc.env)
			}
			viper.Reset()
			t.Cleanup(func() {
				viper.Reset()
				AppConfig = nil
			})

			require.NoError(t, LoadConfig("./definitely-missing"))
			require.NotNil(t, AppConfig)
			require.Equal(t, tc.want, AppConfig.Database.AllowDestructiveMigrations)
		})
	}
}

func TestTracingSampleRatioDefaultsAndOverrides(t *testing.T) {
	cases := []struct {
		name string
		env  string
		set  bool
		want float64
	}{
		{name: "defaults to 0.05 when unset", env: "", set: false, want: 0.05},
		{name: "env override raises to full sampling", env: "1.0", set: true, want: 1.0},
		{name: "unparseable value falls back to default", env: "abc", set: true, want: 0.05},
		{name: "out-of-range value falls back to default", env: "2.5", set: true, want: 0.05},
		{name: "negative value falls back to default", env: "-0.1", set: true, want: 0.05},
		{name: "zero is a valid ratio", env: "0", set: true, want: 0.0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.set {
				t.Setenv("TRACE_SAMPLE_RATIO", tc.env)
			}
			viper.Reset()
			t.Cleanup(func() {
				viper.Reset()
				AppConfig = nil
			})

			require.NoError(t, LoadConfig("./definitely-missing"))
			require.NotNil(t, AppConfig)
			require.InDelta(t, tc.want, AppConfig.Tracing.SampleRatio, 1e-9)
		})
	}
}
