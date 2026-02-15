output "game_server_public_ip" {
  description = "Public IP address of the game server EC2 instance"
  value       = aws_instance.game_server.public_ip
}

output "game_server_public_dns" {
  description = "Public DNS name of the game server EC2 instance"
  value       = aws_instance.game_server.public_dns
}

output "game_url" {
  description = "URL to access the game in a browser"
  value       = "http://${aws_instance.game_server.public_ip}:3000"
}

output "ssh_command" {
  description = "SSH command to connect to the game server"
  value       = var.key_pair_name != "" ? "ssh -i <your-key.pem> ec2-user@${aws_instance.game_server.public_ip}" : "Use SSM Session Manager to connect"
}

output "vpc_id" {
  description = "ID of the VPC created for the game server"
  value       = aws_vpc.main.id
}
