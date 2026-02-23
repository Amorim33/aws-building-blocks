# Website Example

This example provisions `WebsiteDeployment` with a private S3 bucket and CloudFront OAC.

## Optional config

```bash
pulumi config set --path aliases[0] www.example.com
pulumi config set certificateArn arn:aws:acm:us-east-1:123456789012:certificate/abc
```
