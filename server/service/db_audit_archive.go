package service

import (
	"context"
	"encoding/csv"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"time"

	"gorm.io/gorm"

	"next-terminal/server/model"
	"next-terminal/server/repository"
)

const (
	// DbAuditRetentionDays SQL 审计在库里保留的天数，更早的记录先备份成文件再从表里删除
	DbAuditRetentionDays = 30
	dbAuditBackupDir     = "data/audit-backup"
)

var dbAuditBackupNameRe = regexp.MustCompile(`^sql-audit-\d{8}-\d{6}\.csv$`)

type DbAuditBackup struct {
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	Created string `json:"created"`
}

func DbAuditBackupDir() string {
	return dbAuditBackupDir
}

func IsValidDbAuditBackupName(name string) bool {
	return dbAuditBackupNameRe.MatchString(name)
}

// ArchiveDatabaseQueryLogs 把 30 天前的 SQL 审计记录备份成 CSV，备份文件写成功之后才删除表里的这些记录。
// 返回备份文件名和归档条数；没有需要归档的记录时文件名为空。
func ArchiveDatabaseQueryLogs(ctx context.Context) (string, int, error) {
	cutoff := time.Now().AddDate(0, 0, -DbAuditRetentionDays)
	db := repository.DatabaseAssetRepository.DB(ctx)

	var total int64
	if err := db.Model(&model.DatabaseQueryLog{}).Where("created < ?", cutoff).Count(&total).Error; err != nil {
		return "", 0, err
	}
	if total == 0 {
		return "", 0, nil
	}

	if err := os.MkdirAll(dbAuditBackupDir, 0o700); err != nil {
		return "", 0, err
	}
	name := fmt.Sprintf("sql-audit-%s.csv", time.Now().Format("20060102-150405"))
	finalPath := filepath.Join(dbAuditBackupDir, name)
	tmpPath := finalPath + ".tmp"

	file, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", 0, err
	}
	cleanupTmp := func() {
		_ = file.Close()
		_ = os.Remove(tmpPath)
	}
	// UTF-8 BOM，Excel 直接打开不会乱码
	if _, err := file.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil {
		cleanupTmp()
		return "", 0, err
	}
	writer := csv.NewWriter(file)
	_ = writer.Write([]string{"时间", "资产", "资产ID", "用户", "来源IP", "库", "SQL", "行数", "耗时(ms)", "结果", "错误"})

	written := 0
	var batch []model.DatabaseQueryLog
	result := db.Model(&model.DatabaseQueryLog{}).Where("created < ?", cutoff).Order("created asc").
		FindInBatches(&batch, 1000, func(tx *gorm.DB, n int) error {
			for _, row := range batch {
				status := "成功"
				if !row.Success {
					status = "失败"
				}
				if err := writer.Write([]string{
					row.Created.Format("2006-01-02 15:04:05"), row.AssetName, row.AssetId, row.Username, row.ClientIP,
					row.DbName, row.Sql, strconv.FormatInt(row.RowCount, 10), strconv.FormatInt(row.CostMs, 10), status, row.Error,
				}); err != nil {
					return err
				}
				written++
			}
			return nil
		})
	if result.Error != nil {
		cleanupTmp()
		return "", 0, result.Error
	}
	writer.Flush()
	if err := writer.Error(); err != nil {
		cleanupTmp()
		return "", 0, err
	}
	if err := file.Sync(); err != nil {
		cleanupTmp()
		return "", 0, err
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return "", 0, err
	}
	if err := os.Rename(tmpPath, finalPath); err != nil {
		_ = os.Remove(tmpPath)
		return "", 0, err
	}

	// 备份文件已经落盘，才删表里的记录
	if err := db.Where("created < ?", cutoff).Delete(&model.DatabaseQueryLog{}).Error; err != nil {
		return name, written, fmt.Errorf("备份已生成（%s），但清理表记录失败：%w", name, err)
	}
	return name, written, nil
}

func ListDbAuditBackups() ([]DbAuditBackup, error) {
	entries, err := os.ReadDir(dbAuditBackupDir)
	if err != nil {
		if os.IsNotExist(err) {
			return []DbAuditBackup{}, nil
		}
		return nil, err
	}
	items := make([]DbAuditBackup, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !dbAuditBackupNameRe.MatchString(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		items = append(items, DbAuditBackup{
			Name:    entry.Name(),
			Size:    info.Size(),
			Created: info.ModTime().Format("2006-01-02 15:04:05"),
		})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Name > items[j].Name })
	return items, nil
}
