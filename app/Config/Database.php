<?php
namespace Config;
use CodeIgniter\Database\Config;
class Database extends Config
{
    public string $filesPath = ROOTPATH . 'writable';
    public string $defaultGroup = 'default';
    public array $default = [
        'DSN'=>'','hostname'=>'','username'=>'','password'=>'','database'=>ROOTPATH.'writable/tuluyan.sqlite',
        'DBDriver'=>'SQLite3','DBPrefix'=>'','pConnect'=>false,'DBDebug'=>true,'charset'=>'utf8',
        'DBCollat'=>'utf8_general_ci','swapPre'=>'','encrypt'=>false,'compress'=>false,'strictOn'=>false,
        'failover'=>[],'port'=>0,'foreignKeys'=>true,'busyTimeout'=>1000,
        'dateFormat'=>['date'=>'Y-m-d','datetime'=>'Y-m-d H:i:s','time'=>'H:i:s'],
    ];
}
