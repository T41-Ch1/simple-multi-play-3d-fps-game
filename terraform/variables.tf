variable "aws_region" {
  description = "AWS region to deploy the game server"
  type        = string
  default     = "ap-northeast-1"
}

variable "environment" {
  description = "Target deployment environment"
  type        = string
  default     = "dev"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "Environment must be dev, staging, or prod."
  }
}

variable "instance_type" {
  description = "EC2 instance type for the game server"
  type        = string
  default     = "t3.micro"
}

variable "key_pair_name" {
  description = "Name of an existing EC2 key pair for SSH access"
  type        = string
  default     = ""
}

variable "my_ip_cidr" {
  description = "Your IP address in CIDR notation for SSH access (e.g., 203.0.113.0/32)"
  type        = string
  default     = "0.0.0.0/0"
}

variable "project_name" {
  description = "Name of the project used for resource naming and tagging"
  type        = string
  default     = "3d-fps-game"
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}
