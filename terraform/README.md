# Terraform - 3D FPS Multiplayer Game Server on AWS

このディレクトリには、マルチプレイヤー3D FPSゲームサーバーをAWS上にデプロイするためのTerraform構成が含まれています。

## アーキテクチャ

```
Internet
    │
    ▼
┌─────────────────────────────────────┐
│  VPC (10.0.0.0/16)                  │
│  ┌───────────────────────────────┐  │
│  │  Public Subnet (10.0.1.0/24)  │  │
│  │  ┌─────────────────────────┐  │  │
│  │  │  EC2 (Amazon Linux 2023)│  │  │
│  │  │  - Node.js              │  │  │
│  │  │  - Express :3000        │  │  │
│  │  │  - WebSocket            │  │  │
│  │  └─────────────────────────┘  │  │
│  └───────────────────────────────┘  │
│                 │                    │
│  Internet Gateway                   │
└─────────────────────────────────────┘
```

## 作成されるAWSリソース

| リソース         | 説明                                           |
| ---------------- | ---------------------------------------------- |
| VPC              | ゲームサーバー専用のネットワーク               |
| Public Subnet    | EC2インスタンスを配置するサブネット            |
| Internet Gateway | インターネットアクセス用                       |
| Route Table      | パブリックルーティング                         |
| Security Group   | ポート 22 (SSH), 80 (HTTP), 3000 (Game) を許可 |
| IAM Role         | SSM Session Manager 用                         |
| EC2 Instance     | ゲームサーバー (Amazon Linux 2023)             |

## 前提条件

- [Terraform](https://developer.hashicorp.com/terraform/install) >= 1.7
- AWS CLI が設定済み（`aws configure`）
- （任意）SSH接続用のEC2キーペア

## ファイル構成

```
terraform/
├── terraform.tf            # Terraform & provider バージョン制約
├── providers.tf            # AWS provider 設定
├── variables.tf            # 入力変数の定義
├── locals.tf               # ローカル値
├── main.tf                 # VPC, サブネット, SG, EC2 等のリソース
├── outputs.tf              # 出力値（IP, URL等）
├── user_data.sh            # EC2 起動時セットアップスクリプト
├── deploy.sh               # ゲームファイルデプロイスクリプト
├── terraform.tfvars.example # 変数値のサンプル
└── .gitignore              # Terraform 関連の除外設定
```

## 使い方

### 1. 変数ファイルを準備

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
```

`terraform.tfvars` を編集して環境に合わせた値を設定します：

```hcl
aws_region    = "ap-northeast-1"
environment   = "dev"
instance_type = "t3.micro"
key_pair_name = "my-key-pair"      # SSH接続する場合
my_ip_cidr    = "203.0.113.0/32"   # SSH許可するIPアドレス
project_name  = "3d-fps-game"
```

### 2. インフラをデプロイ

```bash
terraform init
terraform plan
terraform apply
```

### 3. ゲームファイルをデプロイ

```bash
chmod +x deploy.sh
./deploy.sh <EC2_PUBLIC_IP> <path/to/your-key.pem>
```

### 4. ゲームにアクセス

`terraform apply` 完了後に表示される `game_url` にブラウザでアクセスします：

```
http://<EC2_PUBLIC_IP>:3000
```

## 入力変数

| 変数名          | 説明                                    | デフォルト値        |
| --------------- | --------------------------------------- | ------------------- |
| `aws_region`    | デプロイ先のAWSリージョン               | `ap-northeast-1`    |
| `environment`   | デプロイ環境 (`dev`, `staging`, `prod`) | `dev`               |
| `instance_type` | EC2インスタンスタイプ                   | `t3.micro`          |
| `key_pair_name` | SSH用のEC2キーペア名                    | `""` (空 = SSH無効) |
| `my_ip_cidr`    | SSH許可するIPアドレス (CIDR)            | `0.0.0.0/0`         |
| `project_name`  | リソース命名に使用するプロジェクト名    | `3d-fps-game`       |
| `vpc_cidr`      | VPCのCIDRブロック                       | `10.0.0.0/16`       |

## 出力値

| 出力名                   | 説明                           |
| ------------------------ | ------------------------------ |
| `game_server_public_ip`  | EC2インスタンスのパブリックIP  |
| `game_server_public_dns` | EC2インスタンスのパブリックDNS |
| `game_url`               | ゲームにアクセスするURL        |
| `ssh_command`            | SSH接続コマンド                |
| `vpc_id`                 | 作成されたVPCのID              |

## セキュリティ

- EBSボリュームは暗号化が有効
- IMDSv2（Instance Metadata Service v2）が必須に設定
- SSM Session Manager によるキーレスSSHアクセスに対応
- セキュリティグループで最小限のポートのみ許可
- `my_ip_cidr` でSSHアクセス元IPを制限可能

## インフラの削除

```bash
terraform destroy
```

> **注意**: `terraform destroy` を実行するとすべてのリソースが削除されます。
