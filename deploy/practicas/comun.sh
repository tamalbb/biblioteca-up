# Variables comunes de las prácticas 1 a 9 (se cargan con: source comun.sh)
export AWS_PAGER=''
REGION=us-east-2
CUENTA=596639492392
VPC=$(aws ec2 describe-vpcs --filters Name=tag:proyecto,Values=biblioteca --query 'Vpcs[0].VpcId' --output text)
PUB_A=subnet-03332c317c8458d3a; PUB_B=subnet-0c4a011a1e9e1716f
PRIV_A=subnet-05ceb87d5c169c870; PRIV_B=subnet-06270843242fc76a9
TAGS='{Key=proyecto,Value=biblioteca},{Key=equipo,Value=Up},{Key=ambiente,Value=produccion}'
TAGS_CLI='Key=proyecto,Value=biblioteca Key=equipo,Value=Up Key=ambiente,Value=produccion'
AMI=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value --output text)
t() { date -u +%T; }
