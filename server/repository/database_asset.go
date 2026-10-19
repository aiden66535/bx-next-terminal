package repository

import (
	"context"

	"gorm.io/gorm"

	"next-terminal/server/model"
)

var DatabaseAssetRepository = new(databaseAssetRepository)

type databaseAssetRepository struct {
	baseRepository
}

func (r databaseAssetRepository) Find(c context.Context, pageIndex, pageSize int, keyword, dbType, order, field string) (o []model.DatabaseAssetForPage, total int64, err error) {
	db := r.GetDB(c).Table("database_assets").
		Select("database_assets.id,database_assets.name,database_assets.db_type,database_assets.host,database_assets.port,database_assets.username,database_assets.database_name,database_assets.access_gateway_id,database_assets.tags,database_assets.description,database_assets.created,database_assets.owner,database_assets.active,database_assets.status_message," +
			"case when database_assets.access_gateway_id is null or database_assets.access_gateway_id = '' then '直连' else 'SSH 网关' end as gateway_type")
	dbCounter := r.GetDB(c).Table("database_assets")

	if len(keyword) > 0 {
		like := "%" + keyword + "%"
		cond := "(database_assets.name like ? or database_assets.host like ? or database_assets.username like ? or database_assets.tags like ?)"
		db = db.Where(cond, like, like, like, like)
		dbCounter = dbCounter.Where(cond, like, like, like, like)
	}
	if len(dbType) > 0 {
		db = db.Where("database_assets.db_type = ?", dbType)
		dbCounter = dbCounter.Where("database_assets.db_type = ?", dbType)
	}

	if err = dbCounter.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	if order == "ascend" {
		order = "asc"
	} else {
		order = "desc"
	}
	if field == "name" {
		field = "name"
	} else {
		field = "created"
	}

	err = db.Order("database_assets." + field + " " + order).Offset((pageIndex - 1) * pageSize).Limit(pageSize).Find(&o).Error
	if o == nil {
		o = make([]model.DatabaseAssetForPage, 0)
	}
	return
}

func (r databaseAssetRepository) Create(c context.Context, o *model.DatabaseAsset) error {
	return r.GetDB(c).Create(o).Error
}

func (r databaseAssetRepository) FindById(c context.Context, id string) (o model.DatabaseAsset, err error) {
	err = r.GetDB(c).Where("id = ?", id).First(&o).Error
	return
}

// UpdateById 使用 map 更新，保证清空字段（如标签、网关）也能保存
func (r databaseAssetRepository) UpdateById(c context.Context, values map[string]interface{}, id string) error {
	return r.GetDB(c).Model(&model.DatabaseAsset{}).Where("id = ?", id).Updates(values).Error
}

func (r databaseAssetRepository) DeleteById(c context.Context, id string) error {
	return r.GetDB(c).Where("id = ?", id).Delete(&model.DatabaseAsset{}).Error
}

func (r databaseAssetRepository) CreateQueryLog(c context.Context, o *model.DatabaseQueryLog) error {
	return r.GetDB(c).Create(o).Error
}

func (r databaseAssetRepository) FindQueryLogs(c context.Context, assetId string, pageIndex, pageSize int) (o []model.DatabaseQueryLog, total int64, err error) {
	db := r.GetDB(c).Model(&model.DatabaseQueryLog{}).Where("asset_id = ?", assetId)
	if err = db.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err = db.Order("created desc").Offset((pageIndex - 1) * pageSize).Limit(pageSize).Find(&o).Error
	if o == nil {
		o = make([]model.DatabaseQueryLog, 0)
	}
	return
}

// FindAllQueryLogs 全局 SQL 审计：可按关键字（SQL / 资产名）、用户、结果过滤
func (r databaseAssetRepository) FindAllQueryLogs(c context.Context, pageIndex, pageSize int, keyword, username, success string) (o []model.DatabaseQueryLog, total int64, err error) {
	db := r.GetDB(c).Model(&model.DatabaseQueryLog{})
	if len(keyword) > 0 {
		like := "%" + keyword + "%"
		db = db.Where("(sql like ? or asset_name like ? or db_name like ?)", like, like, like)
	}
	if len(username) > 0 {
		db = db.Where("username like ?", "%"+username+"%")
	}
	switch success {
	case "true":
		db = db.Where("success = ?", true)
	case "false":
		db = db.Where("success = ?", false)
	}
	if err = db.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err = db.Order("created desc").Offset((pageIndex - 1) * pageSize).Limit(pageSize).Find(&o).Error
	if o == nil {
		o = make([]model.DatabaseQueryLog, 0)
	}
	return
}

// DB 暴露底层 gorm 连接，给归档任务这类需要批量读取的场景使用
func (r databaseAssetRepository) DB(c context.Context) *gorm.DB {
	return r.GetDB(c)
}
