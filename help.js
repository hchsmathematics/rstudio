// Commands from the Higher Applications of Mathematics R Studio data booklet
export default [
  ['Entering data', [
    ['mydata <- read.csv("excel_data.csv")', 'Read a CSV file from the working directory. First use Session > Set Working Directory > Choose Directory.'],
    ['attach(mydata)', 'Use the column names as variable names.'],
    ['detach(mydata)', 'Do this at the end of your analysis.']]],
  ['Graphics: numerical variables', [
    ['hist(X, main="Title", xlab="x-axis label", ylab="Frequency")', 'Histogram of X.'],
    ['boxplot(Y, main="Title", ylab="y-axis label")', 'Boxplot of Y.'],
    ['boxplot(X, Y, main="Title", xlab="x-axis label", ylab="y-axis label", names=c("X","Y"))', 'Comparative boxplot.'],
    ['plot(X, Y, main="Scatterplot of Y on X", xlab="x-axis label", ylab="y-axis label")', 'Scatterplot of Y on X.']]],
  ['Graphics: categorical variables', [
    ['table(X)', 'Count the observations in each category.'],
    ['pie(table(X), main="Title")', 'Pie chart.'],
    ['barplot(table(X), main="Title", xlab="x-axis label", ylab="Frequency")', 'Bar chart.']]],
  ['Descriptive statistics', [
    ['mean(X)', 'Mean.'],
    ['sd(X)', 'Standard deviation.'],
    ['summary(X)', 'Minimum, quartiles, median, mean and maximum.'],
    ['IQR(X)', 'Interquartile range.'],
    ['prop.table(table(X))', 'Proportion in each category.'],
    ['prop.table(table(X))*100', 'Percentage in each category.'],
    ['table(X, Y)', 'Cross-tabulation of two categorical variables.']]],
  ['Correlation and regression', [
    ['cor.test(X, Y)', 'Correlation, with a test of zero correlation.'],
    ['lm(Y ~ X)', 'Fit a linear model (regression line).'],
    ['abline(lm(Y ~ X))', 'Add the regression line to an existing scatterplot.'],
    ['summary(lm(Y ~ X))', 'Includes R-squared, the coefficient of determination.'],
    ['predict(lm(Y ~ X), newdata=data.frame(X=C), interval="pred")', 'Predicted Y when X = C, with a 95% prediction interval. Replace C with a number.']]],
  ['Hypothesis testing', [
    ['t.test(X, Y)', 'Two-sample t-test.'],
    ['t.test(X, Y, paired=TRUE)', 'Paired t-test.'],
    ['prop.test(x = c(a, b), n = c(n1, n2))', 'Two-sample test for equality of proportions.']]]
];
