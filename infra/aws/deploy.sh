#!/usr/bin/env bash
# Deploys RoadSetu to one AWS EC2 server (Mumbai), with HTTPS. Run it in AWS CloudShell.
# Usage: bash infra/aws/deploy.sh [staff-code]
# The site comes up at https://<ip-with-dashes>.sslip.io about 10 minutes later.
set -euo pipefail
export AWS_DEFAULT_REGION=${AWS_REGION:-ap-south-1}
STAFF=${1:-setu-$RANDOM}
TYPE=${INSTANCE_TYPE:-t3.medium}   # 2 vCPU, 4 GB: the server and a 1.5B model on CPU
NAME=roadsetu-baloon
HERE=$(cd "$(dirname "$0")" && pwd)

if [ -n "$(aws ec2 describe-instances --filters Name=tag:Name,Values=$NAME Name=instance-state-name,Values=pending,running,stopped --query 'Reservations[].Instances[].InstanceId' --output text)" ]; then
  echo "A server named $NAME already exists. Delete it first (see the tear-down line below) or keep using it."; exit 1
fi

AMI=$(aws ssm get-parameter --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id --query Parameter.Value --output text)
VPC=$(aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)
[ "$VPC" = "None" ] && { echo "No default VPC in $AWS_DEFAULT_REGION: create one with: aws ec2 create-default-vpc"; exit 1; }

SG=$(aws ec2 describe-security-groups --filters Name=group-name,Values=$NAME-web Name=vpc-id,Values=$VPC --query 'SecurityGroups[0].GroupId' --output text)
if [ "$SG" = "None" ]; then
  SG=$(aws ec2 create-security-group --group-name $NAME-web --description "RoadSetu web: HTTP and HTTPS only" --vpc-id "$VPC" --query GroupId --output text)
  aws ec2 authorize-security-group-ingress --group-id "$SG" --protocol tcp --port 80 --cidr 0.0.0.0/0 >/dev/null
  aws ec2 authorize-security-group-ingress --group-id "$SG" --protocol tcp --port 443 --cidr 0.0.0.0/0 >/dev/null
fi

# A fixed public IP, so the address (and its HTTPS certificate) survive a reboot.
read -r ALLOC IP < <(aws ec2 allocate-address --domain vpc --tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=$NAME}]" --query '[AllocationId,PublicIp]' --output text)
DOMAIN="${IP//./-}.sslip.io"

# The same cloud-init as the Azure deploy, sized for a 4 GB server, with 2 GB of swap for the build.
sed -e "s/__DOMAIN__/$DOMAIN/" -e "s/__STAFF_CODE__/$STAFF/" -e "s/MemoryMax=6G/MemoryMax=2200M/" \
    -e "s|^runcmd:|runcmd:\n  - fallocate -l 2G /swapfile \&\& chmod 600 /swapfile \&\& mkswap /swapfile \&\& swapon /swapfile|" \
    "$HERE/../azure/cloud-init.yaml" > /tmp/roadsetu-cloud-init.yaml

ID=$(aws ec2 run-instances --image-id "$AMI" --instance-type "$TYPE" --security-group-ids "$SG" \
  --user-data file:///tmp/roadsetu-cloud-init.yaml \
  --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":25,"VolumeType":"gp3"}}]' \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$NAME}]" \
  --query 'Instances[0].InstanceId' --output text)
echo "Starting $ID …"
aws ec2 wait instance-running --instance-ids "$ID"
aws ec2 associate-address --instance-id "$ID" --allocation-id "$ALLOC" >/dev/null

echo
echo "Site:        https://$DOMAIN   (ready in about 10 minutes)"
echo "Staff code:  $STAFF   (control-room actions on the public world; keep it private)"
echo "Progress:    aws ec2 get-console-output --instance-id $ID --latest --output text | tail -20"
echo "Tear down:   aws ec2 terminate-instances --instance-ids $ID && sleep 90 && aws ec2 release-address --allocation-id $ALLOC"
