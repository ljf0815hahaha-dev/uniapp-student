# 云数据库集合与权限

所有写操作走云函数。客户端只读公开业务数据，禁止直写。

## 集合

### meta（`_id = sys`）
| 字段 | 类型 | 说明 |
|---|---|---|
| adminOpenId | string | 首位管理员 |
| teacherCode | string | 6 位教师升权码 |
| updatedAt | number | |

权限：`read: false, write: false`

### users（`_id = openid`）
| 字段 | 类型 | 说明 |
|---|---|---|
| role | string | guest / student / teacher / admin |
| classId | string | |
| nickname | string | |
| createdAt | number | |
| updatedAt | number | |

权限：`read: doc._id == auth.openid, write: false`

### classes
| 字段 | 类型 | 说明 |
|---|---|---|
| name | string | |
| teacherOpenId | string | 创建者 |
| studentCode | string | 6 位入班码，唯一 |
| status | string | active / archived |
| createdAt | number | |

索引：`studentCode` unique  
权限：`read: false, write: false`（入班走云函数）

### activities
| 字段 | 类型 | 说明 |
|---|---|---|
| classId | string | |
| title | string | |
| status | string | draft / published / closed |
| termCount | number | |
| selectedCount | number | |
| createdAt | number | |
| publishedAt | number | |

索引：`classId + status`  
权限：`read: true, write: false`

### terms
| 字段 | 类型 | 说明 |
|---|---|---|
| activityId | string | |
| text | string | |
| order | number | |
| selectedByOpenId | string \| null | |
| selectedAt | number | |
| explanation | string | |
| explainedAt | number | |
| studentNickname | string | 冗余，便于导出 |

索引：`activityId + order`  
权限：`read: true, write: false`

### board_elements
| 字段 | 类型 | 说明 |
|---|---|---|
| activityId | string | |
| type | string | node / line / arrow / rect / text |
| termId | string | 词条节点 |
| lockedKind | string | term 节点不可删除，可移动 |
| x, y, w, h | number | |
| x2, y2 | number | 自由线段终点 |
| fromId, toId | string | 连接到节点 |
| text | string | |
| color | string | |
| strokeWidth | number | |
| updatedAt | number | |

索引：`activityId`  
权限：`read: true, write: false`

### export_files
| 字段 | 类型 | 说明 |
|---|---|---|
| activityId | string | |
| type | string | summary / board-png / board-pdf |
| fileID | string | 云存储 |
| createdBy | string | |
| createdAt | number | |

权限：`read: false, write: false`

## 建议在控制台创建的索引

```
terms: { activityId: 1, order: 1 }
terms: { activityId: 1, selectedByOpenId: 1 }
board_elements: { activityId: 1 }
classes: { studentCode: 1 } unique
activities: { classId: 1, status: 1 }
```
