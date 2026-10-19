package model

import (
	"next-terminal/server/common"
)

// DatabaseAsset 数据库资产
type DatabaseAsset struct {
	ID              string          `gorm:"primary_key,type:varchar(36)" json:"id"`
	Name            string          `gorm:"type:varchar(500)" json:"name"`
	DbType          string          `gorm:"type:varchar(50)" json:"dbType"`
	Host            string          `gorm:"type:varchar(500)" json:"host"`
	Port            int             `gorm:"type:int(5)" json:"port"`
	Username        string          `gorm:"type:varchar(200)" json:"username"`
	Password        string          `gorm:"type:varchar(500)" json:"password"`
	DatabaseName    string          `gorm:"type:varchar(200)" json:"databaseName"`
	AccessGatewayId string          `gorm:"type:varchar(36)" json:"accessGatewayId"`
	Tags            string          `json:"tags"`
	Description     string          `json:"description"`
	Created         common.JsonTime `json:"created"`
	Owner           string          `gorm:"index,type:varchar(36)" json:"owner"`
	Active          bool            `json:"active"`
	StatusMessage   string          `gorm:"type:varchar(500)" json:"statusMessage"`
}

func (r *DatabaseAsset) TableName() string {
	return "database_assets"
}

type DatabaseAssetForPage struct {
	ID              string          `json:"id"`
	Name            string          `json:"name"`
	DbType          string          `json:"dbType"`
	Host            string          `json:"host"`
	Port            int             `json:"port"`
	Username        string          `json:"username"`
	DatabaseName    string          `json:"databaseName"`
	AccessGatewayId string          `json:"accessGatewayId"`
	GatewayType     string          `json:"gatewayType"`
	Tags            string          `json:"tags"`
	Description     string          `json:"description"`
	Created         common.JsonTime `json:"created"`
	Owner           string          `json:"owner"`
	Active          bool            `json:"active"`
	StatusMessage   string          `json:"statusMessage"`
}
